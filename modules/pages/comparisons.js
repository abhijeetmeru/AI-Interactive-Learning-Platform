// Comparisons: an index of side-by-side comparisons of ideas that are easy to
// mix up. Each card opens #/comparison/:id.

import { h } from '../dom.js';
import { pageHeader, linkCard, section } from '../components.js';
import { COMPARISONS } from '../../data/comparisons.js';
import { TRACKS } from '../../data/tracks.js';

export function render() {
  const byTrack = TRACKS.map((t) => ({ track: t, items: COMPARISONS.filter((c) => c.track === t.id) })).filter((g) => g.items.length);
  return {
    title: 'Comparisons',
    main: h(
      'div',
      { class: 'page' },
      pageHeader({
        eyebrow: 'Review',
        title: 'Comparisons',
        lead: 'Ideas that are easy to confuse, side by side: what each one does, when to choose it, and the mix-up to avoid. Every column links to the lesson with the details and measurements.',
      }),
      byTrack.map(({ track, items }) =>
        section(
          { title: track.name, id: `cmp-${track.id}` },
          h(
            'div',
            { class: 'card-grid card-grid-3' },
            items.map((c) => linkCard({ href: `#/comparison/${c.id}`, title: c.title, body: c.summary, meta: `${c.columns.length} options compared`, track: c.track, iconName: 'columns' })),
          ),
        ),
      ),
      h('p', {}, h('a', { class: 'btn btn-secondary', href: '#/decision-guides' }, 'Need to choose? Try a decision guide')),
    ),
  };
}
