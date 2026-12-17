// Track overview. Lessons tagged with the track are listed here from
// Milestone 3, when the curriculum data exists.

import { h } from '../dom.js';
import { pageHeader, comingLaterPanel, asideBlock, trackBadge } from '../components.js';
import { getTrack, TRACKS } from '../../data/tracks.js';
import { PLANNED_SECTIONS } from '../../data/build-status.js';
import { render as renderNotFound } from './not-found.js';

export function render(route) {
  const track = getTrack(route.params.id);
  if (!track) return renderNotFound(route);

  return {
    title: `${track.name} track`,
    main: h(
      'div',
      { class: 'page', dataset: { track: track.id } },
      pageHeader({
        eyebrow: 'Browse by track',
        title: `${track.name} track`,
        lead: track.description,
        badges: [trackBadge(track.id)],
      }),
      comingLaterPanel(PLANNED_SECTIONS.track),
      h(
        'p',
        { class: 'muted' },
        'Tracks cut across levels: a track groups every lesson on one subject, from Beginner to Advanced, so you can follow one subject end to end.',
      ),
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
