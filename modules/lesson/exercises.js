// Exercise widgets. Types:
//   predict / design  – choose one option; feedback explains every option
//   calculate         – type a number (decimals or a fraction like 4/5); checked with a tolerance
//   build / fix-bug   – write code; it runs in the sandbox with the exercise's check code
// Every exercise has progressive hints (one at a time) and a solution shown
// only on explicit request. Solved exercises are saved.

import { h, replaceChildren } from '../dom.js';
import { icon } from '../icons.js';
import { createEditor } from '../code-editor.js';
import { consoleLine } from '../console-view.js';
import { renderInline, codeBlock } from './blocks.js';
import { getState, update } from '../storage.js';
import { recordExerciseSolved, isExerciseSolved } from '../progress.js';

const TYPE_LABEL = { predict: 'Predict', calculate: 'Calculate', build: 'Build', 'fix-bug': 'Fix the bug', design: 'Design', 'attack-defend': 'Attack & defend' };

/** Parse "0.8", "4/5", "-0.135", "1,536" → number, or null. */
export function parseNumberAnswer(raw) {
  const t = String(raw).trim().replace(/,/g, '').replace(/−/g, '-');
  const frac = t.match(/^(-?\d+(?:\.\d+)?)\s*\/\s*(-?\d+(?:\.\d+)?)$/);
  if (frac) return Number(frac[2]) === 0 ? null : Number(frac[1]) / Number(frac[2]);
  return /^-?\d*\.?\d+(e-?\d+)?$/i.test(t) ? Number(t) : null;
}

/**
 * @param {object} ex exercise
 * @param {{ lessonId: string, terms: Map<string,string>, runCode: (code: string, onEvent: (e:any)=>void) => Promise<any>, onSolved: () => void, track: (d: {destroy?: () => void}) => void }} ctx
 */
export function renderExercise(ex, ctx) {
  const solvedBadge = h('span', { class: 'ex-solved', hidden: !isExerciseSolved(ex.id) }, icon('check', { size: 14 }), 'Solved');
  const feedback = h('div', { class: 'ex-feedback', attrs: { 'aria-live': 'polite' } });

  function markSolved() {
    recordExerciseSolved(ex.id, ctx.lessonId);
    solvedBadge.hidden = false;
    ctx.onSolved();
  }

  // ----- hints -----
  let shown = 0;
  const hintList = h('ol', { class: 'ex-hints' });
  const hintBtn = h('button', { type: 'button', class: 'btn btn-secondary btn-sm' }, `Show a hint (1 of ${ex.hints.length})`);
  hintBtn.addEventListener('click', () => {
    hintList.append(h('li', {}, renderInline(ex.hints[shown], ctx)));
    shown += 1;
    if (shown >= ex.hints.length) {
      hintBtn.disabled = true;
      hintBtn.textContent = 'No more hints';
    } else hintBtn.textContent = `Show another hint (${shown + 1} of ${ex.hints.length})`;
  });

  // ----- solution (explicit request) -----
  const solutionBox = h('div', { class: 'ex-solution', hidden: true });
  const solutionBtn = h('button', { type: 'button', class: 'btn btn-ghost btn-sm', attrs: { 'aria-expanded': 'false' } }, 'Show solution');
  solutionBtn.addEventListener('click', () => {
    const open = solutionBox.hidden;
    solutionBox.hidden = !open;
    solutionBtn.setAttribute('aria-expanded', String(open));
    solutionBtn.textContent = open ? 'Hide solution' : 'Show solution';
    if (open && solutionBox.childElementCount === 0) {
      solutionBox.append(
        h('p', { class: 'ex-solution-title' }, 'Solution'),
        ex.type === 'calculate' && h('p', {}, h('strong', {}, `Answer: ${ex.answer}${ex.unit ? ' ' + ex.unit : ''}`)),
        h('p', {}, renderInline(ex.solution.explanation, ctx)),
        ex.solution.code && codeBlock({ code: ex.solution.code, lang: 'javascript' }, ctx),
      );
    }
  });

  // ----- body by type -----
  let body;
  if (ex.type === 'predict' || ex.type === 'design') {
    const name = `ex-${ex.id}`;
    const inputs = [];
    body = h(
      'form',
      {
        class: 'ex-form',
        onSubmit: (e) => {
          e.preventDefault();
          const i = inputs.findIndex((x) => x.checked);
          if (i < 0) return replaceChildren(feedback, h('p', { class: 'field-error' }, 'Choose an option first.'));
          const opt = ex.options[i];
          replaceChildren(
            feedback,
            h('p', { class: opt.correct ? 'fb-correct' : 'fb-wrong' }, h('strong', {}, opt.correct ? '✓ Correct. ' : '✗ Not quite. '), renderInline(opt.why, ctx)),
            !opt.correct && h('p', { class: 'muted' }, 'Try another option, or take a hint.'),
          );
          if (opt.correct) markSolved();
        },
      },
      h(
        'fieldset',
        {},
        h('legend', { class: 'visually-hidden' }, 'Options'),
        ex.options.map((o, i) => {
          const input = h('input', { type: 'radio', name, value: String(i) });
          inputs.push(input);
          return h('label', { class: 'choice' }, input, h('span', {}, renderInline(o.text, ctx)));
        }),
      ),
      h('button', { type: 'submit', class: 'btn btn-primary btn-sm' }, 'Check answer'),
    );
  } else if (ex.type === 'calculate') {
    const input = h('input', { type: 'text', inputMode: 'decimal', class: 'ex-number', attrs: { 'aria-label': 'Your answer', autocomplete: 'off' } });
    body = h(
      'form',
      {
        class: 'ex-form ex-calc',
        onSubmit: (e) => {
          e.preventDefault();
          const v = parseNumberAnswer(input.value);
          if (v === null) return replaceChildren(feedback, h('p', { class: 'field-error' }, 'Enter a number such as 0.75 or a fraction such as 3/4.'));
          const ok = Math.abs(v - ex.answer) <= ex.tolerance;
          replaceChildren(feedback, h('p', { class: ok ? 'fb-correct' : 'fb-wrong' }, ok ? `✓ Correct — ${ex.answer}.` : `✗ ${v} is not right yet. Check each step, or take a hint.`));
          if (ok) markSolved();
        },
      },
      h('label', { class: 'field-label' }, 'Your answer ', input),
      h('button', { type: 'submit', class: 'btn btn-primary btn-sm' }, 'Check answer'),
    );
  } else {
    // build / fix-bug
    const key = `exercise:${ex.id}`;
    const editorHost = h('div', { class: 'pg-editor ex-editor' });
    const results = h('ul', { class: 'ex-checks', attrs: { 'aria-label': 'Check results' } });
    const out = h('ol', { class: 'cv-list ex-console', attrs: { 'aria-label': 'Console output' } });
    const runBtn = h('button', { type: 'button', class: 'btn btn-primary btn-sm' }, icon('run', { size: 16 }), 'Run checks');
    const resetBtn = h('button', { type: 'button', class: 'btn btn-secondary btn-sm' }, icon('reset', { size: 16 }), 'Reset code');
    let editor = null;
    body = h('div', { class: 'ex-code' }, editorHost, h('div', { class: 'pg-actions' }, runBtn, resetBtn), results, out);
    createEditor(editorHost, {
      value: getState().playground[key] ?? ex.starter,
      label: `Code for exercise: ${ex.title}`,
      onRun: () => runBtn.click(),
      onEscape: () => runBtn.focus(),
      onChange: (v) =>
        update((s) => {
          if (v === ex.starter) delete s.playground[key];
          else s.playground[key] = v;
        }),
    }).then((ed) => (editor = ed));
    resetBtn.addEventListener('click', () => editor?.setValue(ex.starter));
    runBtn.addEventListener('click', async () => {
      if (!editor) return;
      runBtn.disabled = true;
      replaceChildren(results);
      replaceChildren(out);
      replaceChildren(feedback, h('p', { class: 'muted' }, 'Running your code and the checks…'));
      editor.markErrorLine(null);
      const code = `${editor.getValue()}\n;{\n${ex.checkCode}\n}`;
      const r = await ctx.runCode(code, (e) => {
        if (e.type === 'console') out.append(consoleLine(e.level, e.args));
        if (e.type === 'error') {
          out.append(consoleLine('error', [{ t: 'string', v: `${e.error.name}: ${e.error.message}${e.error.where ? ` (line ${e.error.where.line})` : ''}` }]));
          if (e.error.where) editor.markErrorLine(e.error.where.line);
        }
      });
      runBtn.disabled = false;
      const checks = r.checks ?? [];
      replaceChildren(
        results,
        checks.map((c) => h('li', { class: c.pass ? 'is-pass' : 'is-fail' }, h('span', { attrs: { 'aria-hidden': 'true' } }, c.pass ? '✓ ' : '✗ '), h('span', { class: 'visually-hidden' }, c.pass ? 'Passed: ' : 'Failed: '), c.name, c.detail && h('span', { class: 'muted' }, ` — ${c.detail}`))),
      );
      const allPass = r.status === 'done' && checks.length > 0 && checks.every((c) => c.pass);
      if (r.status === 'timeout') replaceChildren(feedback, h('p', { class: 'fb-wrong' }, 'Your code stopped responding (an infinite loop?). The sandbox was restarted.'));
      else if (allPass) {
        replaceChildren(feedback, h('p', { class: 'fb-correct' }, `✓ All ${checks.length} checks pass.`));
        markSolved();
      } else if (checks.length === 0) replaceChildren(feedback, h('p', { class: 'fb-wrong' }, 'The checks could not run — fix the error shown below first.'));
      else replaceChildren(feedback, h('p', { class: 'fb-wrong' }, `${checks.filter((c) => c.pass).length} of ${checks.length} checks pass. Read the failing ones above.`));
    });
  }

  return h(
    'article',
    { class: 'exercise', id: `ex-${ex.id}`, dataset: { difficulty: ex.difficulty } },
    h(
      'header',
      { class: 'ex-head' },
      h('span', { class: `badge badge-diff badge-${ex.difficulty}` }, ex.difficulty[0].toUpperCase() + ex.difficulty.slice(1)),
      h('span', { class: 'badge badge-neutral' }, TYPE_LABEL[ex.type]),
      h('h4', { class: 'ex-title' }, ex.title),
      solvedBadge,
    ),
    h('p', { class: 'ex-task' }, renderInline(ex.task, ctx)),
    (ex.inputs || ex.expected || ex.constraints) &&
      h(
        'dl',
        { class: 'ex-meta' },
        ex.inputs && [h('dt', {}, 'Inputs'), h('dd', {}, renderInline(ex.inputs, ctx))],
        ex.expected && [h('dt', {}, 'Expected'), h('dd', {}, renderInline(ex.expected, ctx))],
        ex.constraints && [h('dt', {}, 'Constraints'), h('dd', {}, renderInline(ex.constraints, ctx))],
      ),
    body,
    feedback,
    h('div', { class: 'ex-help' }, hintBtn, solutionBtn),
    hintList,
    solutionBox,
  );
}

/** All exercises of a lesson, grouped by difficulty. */
export function renderExercises(lesson, ctx) {
  const order = ['easy', 'medium', 'hard'];
  return h(
    'div',
    { class: 'exercises' },
    order.map((d) => {
      const list = lesson.exercises.filter((e) => e.difficulty === d);
      if (list.length === 0) return null;
      return h('section', { class: 'ex-group', attrs: { 'aria-label': `${d} exercises` } }, h('h3', { class: 'ex-group-title' }, d[0].toUpperCase() + d.slice(1)), list.map((ex) => renderExercise(ex, ctx)));
    }),
  );
}
