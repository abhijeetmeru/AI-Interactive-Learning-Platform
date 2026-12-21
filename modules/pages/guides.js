// Decision guides: an index. Each guide is a few questions that end in a
// recommendation with reasons and lessons (#/guide/:id).

import { h } from '../dom.js';
import { pageHeader, linkCard } from '../components.js';
import { GUIDES } from '../../data/guides.js';
import { allPaths } from '../../engine/decision-tree.js';

export function render() {
  return {
    title: 'Decision guides',
    main: h(
      'div',
      { class: 'page' },
      pageHeader({
        eyebrow: 'Review',
        title: 'Decision guides',
        lead: 'Answer a few questions about your situation and get a recommendation, the reasons for it, what to watch out for, and the lessons to read next. Your answers stay in the address bar, so you can share or bookmark a result.',
      }),
      h(
        'div',
        { class: 'card-grid card-grid-3' },
        GUIDES.map((g) => {
          const results = new Set(allPaths(g).map((p) => p.result)).size;
          return linkCard({ href: `#/guide/${g.id}`, title: g.title, body: g.summary, meta: `${results} possible recommendations`, track: g.track, iconName: 'signpost' });
        }),
      ),
      h('p', {}, h('a', { class: 'btn btn-secondary', href: '#/comparisons' }, 'See the options side by side in Comparisons')),
    ),
  };
}
