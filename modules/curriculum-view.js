// Shared rendering of curriculum topics: one row per topic with its number,
// title, track, easy example and status. Built lessons link to the lesson;
// unbuilt ones are non-interactive and labelled "Coming later".

import { h } from './dom.js';
import { icon } from './icons.js';
import { trackBadge } from './components.js';
import { isBuilt } from '../data/lessons/index.js';
import { getLevel } from '../data/levels.js';
import { isLessonComplete } from './progress.js';

/** @param {import('../data/curriculum.js').Topic & { level: string, module: number }} entry */
export function topicRow(entry) {
  const built = isBuilt(entry.id);
  const done = built && isLessonComplete(entry.id);
  const level = getLevel(entry.level);
  const num = entry.topic === 0 ? 'Start' : `#${entry.topic}`;
  const titleEl = built ? h('a', { class: 'topic-title', href: `#/lesson/${entry.id}` }, entry.title) : h('span', { class: 'topic-title' }, entry.title);
  return h(
    'li',
    { class: ['topic-row', built ? 'is-built' : 'is-later', done && 'is-done'], dataset: { track: entry.track } },
    h('span', { class: 'topic-num' }, num),
    h(
      'div',
      { class: 'topic-main' },
      h('div', { class: 'topic-head' }, titleEl, trackBadge(entry.track)),
      h('p', { class: 'topic-example' }, entry.easyExample),
    ),
    h(
      'span',
      { class: 'topic-status' },
      done
        ? [icon('check', { size: 14 }), 'Completed']
        : built
          ? [icon('playIcon', { size: 12 }), 'Available']
          : [icon('clock', { size: 14 }), `Coming later · M${level.milestone}`],
    ),
  );
}

/** A list of topic rows. */
export function topicList(entries, label) {
  return h('ol', { class: 'topic-list', attrs: label ? { 'aria-label': label } : {} }, entries.map(topicRow));
}
