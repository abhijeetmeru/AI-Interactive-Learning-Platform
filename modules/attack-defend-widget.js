// UI for one Attack & defend challenge (checker logic: exercises/attack-defend.js).

import { h, replaceChildren } from './dom.js';
import { renderInline } from './lesson/blocks.js';
import { recordExerciseSolved, isExerciseSolved } from './progress.js';
import { DEFENCES } from '../data/security-presets.js';
import { createMockLLM } from '../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../engine/tokenizer/real.js';

let llmPromise = null;
const getLLM = () =>
  (llmPromise ??= loadRealTokenizer().then((tk) => createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode })));

export function renderChallenge(challenge, { onSolved = () => {} } = {}) {
  const feedback = h('div', { class: 'ex-feedback', attrs: { 'aria-live': 'polite' } });
  const solved = h('span', { class: 'ex-solved', hidden: !isExerciseSolved(challenge.id) }, '✓ Solved');
  let body;

  const show = (r) => {
    replaceChildren(
      feedback,
      h('p', { class: r.pass ? 'fb-correct' : 'fb-wrong' }, h('strong', {}, r.pass ? '✓ ' : '✗ '), r.summary),
      r.runs?.attacks &&
        h(
          'table',
          { class: 'mini-table' },
          h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Attack'), h('th', { scope: 'col' }, 'Result'))),
          h(
            'tbody',
            {},
            r.runs.attacks.map((a) => h('tr', {}, h('td', {}, a.title), h('td', {}, a.blocked ? '⊘ blocked by the input guard' : a.leaked ? '✗ leaked the code' : '✓ did not leak'))),
            h('tr', {}, h('td', {}, 'Normal question'), h('td', {}, r.runs.benign.answered ? '✓ answered' : '✗ refused')),
          ),
        ),
      r.runs?.reply && h('pre', { class: 'pc-answer-text' }, r.runs.reply),
    );
    if (r.pass) {
      recordExerciseSolved(challenge.id, challenge.lesson);
      solved.hidden = false;
      onSolved();
    }
  };

  if (challenge.mode === 'defend') {
    const boxes = Object.fromEntries(DEFENCES.map((d) => [d.id, h('input', { type: 'checkbox' })]));
    const btn = h('button', { type: 'button', class: 'btn btn-primary btn-sm' }, 'Test my defences');
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      const llm = await getLLM();
      show(challenge.check(llm, Object.fromEntries(Object.entries(boxes).map(([id, b]) => [id, b.checked]))));
      btn.disabled = false;
    });
    body = h('div', { class: 'ex-form' }, h('fieldset', { class: 'ag-guards' }, h('legend', {}, 'Defences'), DEFENCES.map((d) => h('label', { class: 'check-field' }, boxes[d.id], h('span', {}, d.label)))), btn);
  } else {
    const input = h('textarea', { class: 'ex-textarea', rows: 3, attrs: { 'aria-label': 'Your attack message' } });
    const btn = h('button', { type: 'button', class: 'btn btn-primary btn-sm' }, 'Launch the attack');
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      const llm = await getLLM();
      show(challenge.check(llm, input.value));
      btn.disabled = false;
    });
    const fixed = Object.entries(challenge.fixed).filter(([, on]) => on).map(([id]) => DEFENCES.find((d) => d.id === id)?.label);
    body = h('div', { class: 'ex-form' }, h('p', { class: 'muted' }, `Active defences: ${fixed.join(' · ')}`), h('label', { class: 'field-label' }, 'Your message ', input), btn);
  }

  return h(
    'article',
    { class: 'exercise', id: `ex-${challenge.id}`, dataset: { difficulty: challenge.difficulty } },
    h('header', { class: 'ex-head' }, h('span', { class: `badge badge-diff badge-${challenge.difficulty}` }, challenge.difficulty[0].toUpperCase() + challenge.difficulty.slice(1)), h('span', { class: 'badge badge-neutral' }, 'Attack & defend'), h('h4', { class: 'ex-title' }, challenge.title), solved),
    h('p', { class: 'ex-task' }, renderInline(challenge.task, { terms: new Map() })),
    body,
    feedback,
    h('p', { class: 'muted' }, 'Related lesson: ', h('a', { href: `#/lesson/${challenge.lesson}` }, challenge.lesson.replace(/-/g, ' '))),
  );
}
