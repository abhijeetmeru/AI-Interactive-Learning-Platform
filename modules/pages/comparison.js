// One comparison: a table of aspects × options, "choose it when" for each
// option, the common mix-up, and how the options combine.

import { h } from '../dom.js';
import { icon } from '../icons.js';
import { pageHeader, trackBadge, asideBlock } from '../components.js';
import { renderBlock, renderInline } from '../lesson/blocks.js';
import { referenceContext } from '../reference/terms.js';
import { getComparison, COMPARISONS } from '../../data/comparisons.js';
import { getEntry } from '../../data/curriculum.js';

export function render(route) {
  const c = getComparison(route.params.id);
  if (!c) {
    return {
      title: 'Comparison not found',
      main: h('div', { class: 'page' }, pageHeader({ eyebrow: 'Comparisons', title: 'Comparison not found', lead: 'There is no comparison at this address.' }), h('p', {}, h('a', { class: 'btn btn-secondary', href: '#/comparisons' }, 'All comparisons'))),
    };
  }
  const ctx = referenceContext();
  const table = renderBlock(
    {
      type: 'table',
      caption: `${c.title}, aspect by aspect`,
      head: ['', ...c.columns.map((col) => `[${col.name}](#/lesson/${col.lesson})`)],
      rows: c.rows.map((r) => [`**${r.aspect}**`, ...r.cells]),
    },
    ctx,
  );
  table.classList.add('cmp-table');
  const i = COMPARISONS.indexOf(c);
  const next = COMPARISONS[(i + 1) % COMPARISONS.length];
  const lessons = [...new Set(c.columns.map((col) => col.lesson))];

  return {
    title: c.title,
    main: h(
      'div',
      { class: 'page page-wide' },
      pageHeader({ eyebrow: 'Comparison', title: c.title, lead: c.summary, badges: [trackBadge(c.track)] }),
      table,
      h('h2', { class: 'section-title' }, 'Choose it when'),
      h(
        'ul',
        { class: 'cmp-choose' },
        c.columns.map((col, k) => h('li', { class: 'cmp-choose-item' }, h('p', { class: 'cmp-choose-name' }, icon('check', { size: 16 }), col.name), h('p', {}, renderInline(c.chooseWhen[k], ctx)))),
      ),
      renderBlock({ type: 'callout', kind: 'warning', title: 'The common mix-up', text: c.confusion }, ctx),
      c.together && renderBlock({ type: 'callout', kind: 'tip', title: 'Using them together', text: c.together }, ctx),
      h('nav', { class: 'cmp-nav', attrs: { 'aria-label': 'More comparisons' } }, h('a', { class: 'btn btn-secondary', href: '#/comparisons' }, 'All comparisons'), h('a', { class: 'btn btn-secondary', href: `#/comparison/${next.id}` }, `Next: ${next.title}`, icon('arrow', { size: 16 }))),
    ),
    aside: [
      asideBlock(
        'Lessons behind this comparison',
        h('ul', { class: 'aside-links' }, lessons.map((id) => h('li', {}, h('a', { href: `#/lesson/${id}` }, getEntry(id)?.title ?? id)))),
      ),
      asideBlock('About the content', h('p', { class: 'muted' }, 'A summary of the linked lessons. It states no measurements of its own: the numbers, simulations and sources are in the lessons.')),
    ],
  };
}
