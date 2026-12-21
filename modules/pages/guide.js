// One decision guide: questions one at a time, the answers so far (each can
// be changed), and the recommendation at the end. The answers live in the URL
// (?a=0.2.1), so back, refresh and sharing all work.

import { h, replaceChildren } from '../dom.js';
import { icon } from '../icons.js';
import { pageHeader, trackBadge } from '../components.js';
import { renderInline } from '../lesson/blocks.js';
import { referenceContext } from '../reference/terms.js';
import { getGuide } from '../../data/guides.js';
import { walkGuide, encodeAnswers, decodeAnswers } from '../../engine/decision-tree.js';
import { getEntry } from '../../data/curriculum.js';

export function render(route) {
  const guide = getGuide(route.params.id);
  if (!guide) {
    return {
      title: 'Guide not found',
      main: h('div', { class: 'page' }, pageHeader({ eyebrow: 'Decision guides', title: 'Guide not found', lead: 'There is no decision guide at this address.' }), h('p', {}, h('a', { class: 'btn btn-secondary', href: '#/decision-guides' }, 'All decision guides'))),
    };
  }
  const ctx = referenceContext();
  let answers = decodeAnswers(route.query.a);
  const host = h('div', { class: 'dg' });

  function go(next, { focus = true } = {}) {
    answers = next;
    const walk = walkGuide(guide, answers);
    answers = walk.steps.map((s) => s.choice); // drop answers that no longer apply
    history.replaceState(null, '', `#/guide/${guide.id}${answers.length ? `?a=${encodeAnswers(answers)}` : ''}`);
    draw(walk);
    if (focus) host.querySelector('.dg-focus')?.focus();
  }

  function draw(walk) {
    const answered = h(
      'ol',
      { class: 'dg-answered', attrs: { 'aria-label': 'Your answers' } },
      walk.steps.map((s, i) =>
        h(
          'li',
          { class: 'dg-answer' },
          h('p', { class: 'dg-answer-q muted' }, s.node.text),
          h('p', { class: 'dg-answer-a' }, icon('check', { size: 16 }), s.node.options[s.choice].label),
          h('button', { type: 'button', class: 'btn btn-ghost btn-sm', attrs: { 'aria-label': `Change the answer to: ${s.node.text}` }, onClick: () => go(answers.slice(0, i)) }, 'Change'),
        ),
      ),
    );
    const n = walk.node;
    let current;
    if (!walk.done) {
      current = h(
        'fieldset',
        { class: 'dg-question' },
        h('legend', { class: 'dg-q dg-focus', tabIndex: -1 }, `Question ${walk.steps.length + 1}: ${n.text}`),
        n.help && h('p', { class: 'muted' }, n.help),
        h(
          'div',
          { class: 'dg-options' },
          n.options.map((o, i) =>
            h('button', { type: 'button', class: 'dg-option', onClick: () => go([...answers, i]) }, h('span', { class: 'dg-option-label' }, o.label), o.detail && h('span', { class: 'dg-option-detail muted' }, o.detail)),
          ),
        ),
      );
    } else {
      current = h(
        'section',
        { class: 'dg-result', attrs: { 'aria-labelledby': 'dg-result-title' } },
        h('p', { class: 'eyebrow' }, 'Recommendation'),
        h('h2', { class: 'dg-result-title dg-focus', id: 'dg-result-title', tabIndex: -1 }, n.title),
        h('p', { class: 'lead' }, renderInline(n.text, ctx)),
        h('h3', { class: 'dg-sub' }, 'Why'),
        h('ul', { class: 'lesson-list' }, n.why.map((w) => h('li', {}, renderInline(w, ctx)))),
        n.watch?.length > 0 && [h('h3', { class: 'dg-sub' }, 'Watch out for'), h('ul', { class: 'lesson-list' }, n.watch.map((w) => h('li', {}, renderInline(w, ctx))))],
        h('h3', { class: 'dg-sub' }, 'Read next'),
        h('ul', { class: 'aside-links dg-lessons' }, n.lessons.map((id) => h('li', {}, h('a', { href: `#/lesson/${id}` }, getEntry(id)?.title ?? id)))),
        h('div', { class: 'dg-actions' }, h('button', { type: 'button', class: 'btn btn-secondary', onClick: () => go([]) }, icon('reset', { size: 16 }), 'Start again'), h('a', { class: 'btn btn-ghost', href: '#/decision-guides' }, 'Other guides')),
      );
    }
    replaceChildren(host, walk.steps.length > 0 && answered, current);
  }

  go(answers, { focus: false });
  return {
    title: guide.title,
    main: h('div', { class: 'page' }, pageHeader({ eyebrow: 'Decision guide', title: guide.title, lead: guide.summary, badges: [trackBadge(guide.track)] }), host),
  };
}
