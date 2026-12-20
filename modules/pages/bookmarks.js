// Bookmarks: lessons the learner saved, newest first, saved only in this browser.

import { h, replaceChildren } from '../dom.js';
import { icon } from '../icons.js';
import { pageHeader, trackBadge, badge } from '../components.js';
import { getState, subscribe } from '../storage.js';
import { toggleBookmark, isLessonComplete } from '../progress.js';
import { getEntry } from '../../data/curriculum.js';
import { getLevel } from '../../data/levels.js';
import { isBuilt } from '../../data/lessons/index.js';

export function render() {
  const list = h('ul', { class: 'practice-list', attrs: { 'aria-label': 'Bookmarked lessons' } });
  const empty = h('div', { class: 'empty-state' }, h('p', {}, 'You have not bookmarked any lessons yet.'), h('p', { class: 'muted' }, 'Open a lesson and choose “Bookmark this lesson” to keep it here.'), h('a', { class: 'btn btn-primary', href: '#/roadmap' }, 'Browse the roadmap'));
  const count = h('p', { class: 'muted', attrs: { role: 'status', 'aria-live': 'polite' } });

  function draw() {
    // Only lessons that exist: an id from an old or edited save is skipped.
    const entries = getState().bookmarks.map(getEntry).filter((e) => e && isBuilt(e.id));
    count.textContent = entries.length === 0 ? '' : `${entries.length} bookmarked ${entries.length === 1 ? 'lesson' : 'lessons'}`;
    list.hidden = entries.length === 0;
    empty.hidden = entries.length > 0;
    replaceChildren(
      list,
      entries.map((e) =>
        h(
          'li',
          { class: 'practice-row', dataset: { track: e.track } },
          h('div', { class: 'practice-head' },
            h('div', { class: 'practice-meta' }, trackBadge(e.track), badge(getLevel(e.level).name, { iconName: 'bars' }), isLessonComplete(e.id) && badge('Completed', { tone: 'success', iconName: 'check' })),
            h('h2', { class: 'practice-title' }, h('a', { href: `#/lesson/${e.id}` }, e.topic ? `#${e.topic} ${e.title}` : e.title)),
            h('button', { type: 'button', class: 'btn btn-secondary', attrs: { 'aria-label': `Remove bookmark: ${e.title}` }, onClick: () => toggleBookmark(e.id) }, icon('bookmark', { size: 16 }), 'Remove'),
          ),
          h('p', { class: 'muted' }, e.easyExample),
        ),
      ),
    );
  }

  draw();
  const off = subscribe(draw);
  return {
    title: 'Bookmarks',
    main: h('div', { class: 'page' }, pageHeader({ eyebrow: 'Your learning', title: 'Bookmarks', lead: 'Lessons you saved to come back to. Bookmarks live in this browser and are included when you export your progress.' }), count, list, empty),
    destroy: off,
  };
}
