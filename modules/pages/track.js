// Track overview: every lesson in the track, across all levels.

import { h } from '../dom.js';
import { pageHeader, section, asideBlock, trackBadge } from '../components.js';
import { topicList } from '../curriculum-view.js';
import { getTrack, TRACKS } from '../../data/tracks.js';
import { LEVELS } from '../../data/levels.js';
import { ALL_ENTRIES } from '../../data/curriculum.js';
import { isBuilt } from '../../data/lessons/index.js';
import { render as renderNotFound } from './not-found.js';

export function render(route) {
  const track = getTrack(route.params.id);
  if (!track) return renderNotFound(route);
  const entries = ALL_ENTRIES.filter((e) => e.track === track.id);

  return {
    title: `${track.name} track`,
    main: h(
      'div',
      { class: 'page page-wide', dataset: { track: track.id } },
      pageHeader({
        eyebrow: 'Browse by track',
        title: `${track.name} track`,
        lead: `${track.description} Tracks cut across levels: follow one to study a subject from Beginner to Advanced.`,
        badges: [trackBadge(track.id), h('span', { class: 'badge badge-neutral' }, `${entries.length} lessons · ${entries.filter((e) => isBuilt(e.id)).length} available`)],
      }),
      LEVELS.map((l) => {
        const list = entries.filter((e) => e.level === l.id);
        return list.length ? section({ id: `track-${l.id}`, title: l.name }, topicList(list, `${l.name} ${track.name} lessons`)) : null;
      }),
    ),
    aside: [
      asideBlock(
        'Other tracks',
        h(
          'ul',
          { class: 'aside-links' },
          TRACKS.filter((t) => t !== track).map((t) =>
            h('li', {}, h('a', { href: `#/track/${t.id}`, dataset: { track: t.id }, class: 'track-link' }, h('span', { class: 'track-dot', attrs: { 'aria-hidden': 'true' } }), t.name)),
          ),
        ),
      ),
    ],
  };
}
