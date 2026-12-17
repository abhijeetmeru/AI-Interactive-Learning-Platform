// Learning Roadmap: every module and topic in order, filterable by track.

import { h, replaceChildren } from '../dom.js';
import { pageHeader, asideBlock, tableOfContents } from '../components.js';
import { topicList } from '../curriculum-view.js';
import { LEVELS } from '../../data/levels.js';
import { TRACKS } from '../../data/tracks.js';
import { ALL_ENTRIES, topicsInModule } from '../../data/curriculum.js';
import { LESSON_LOADERS } from '../../data/lessons/index.js';

export function render(route) {
  let filter = TRACKS.some((t) => t.id === route.query.track) ? route.query.track : null;
  const body = h('div', { class: 'roadmap' });
  const status = h('p', { class: 'muted', attrs: { 'aria-live': 'polite' } });

  const chips = [{ id: null, name: 'All tracks' }, ...TRACKS].map((t) =>
    h(
      'button',
      {
        type: 'button',
        class: 'chip',
        dataset: t.id ? { track: t.id } : {},
        attrs: { 'aria-pressed': String(filter === t.id) },
        onClick: () => {
          filter = t.id;
          history.replaceState(null, '', filter ? `#/roadmap?track=${filter}` : '#/roadmap');
          draw();
        },
      },
      t.id && h('span', { class: 'track-dot', attrs: { 'aria-hidden': 'true' } }),
      t.name,
    ),
  );

  function draw() {
    chips.forEach((c, i) => c.setAttribute('aria-pressed', String(filter === ([null, ...TRACKS.map((t) => t.id)][i]))));
    const visible = ALL_ENTRIES.filter((e) => !filter || e.track === filter);
    status.textContent = filter ? `Showing ${visible.length} topics in the ${TRACKS.find((t) => t.id === filter).name} track.` : `Showing all ${ALL_ENTRIES.length} lessons (orientation + 120 topics).`;
    replaceChildren(
      body,
      LEVELS.map((level) =>
        h(
          'section',
          { class: 'roadmap-level', id: `level-${level.id}`, attrs: { 'aria-labelledby': `level-${level.id}-title` } },
          h('h2', { class: 'section-title', id: `level-${level.id}-title` }, `${level.name}: ${level.tagline}`),
          level.modules.map((m) => {
            const entries = topicsInModule(m.number).filter((e) => !filter || e.track === filter);
            if (entries.length === 0) return null;
            return h('div', { class: 'roadmap-module' }, h('h3', { class: 'module-title' }, `Module ${m.number}: ${m.title}`), topicList(entries, `Module ${m.number} topics`));
          }),
        ),
      ),
    );
  }
  draw();

  const built = Object.keys(LESSON_LOADERS).length;
  return {
    title: 'Learning Roadmap',
    main: h(
      'div',
      { class: 'page page-wide' },
      pageHeader({
        eyebrow: 'Learn',
        title: 'Learning Roadmap',
        lead: 'The whole course in order: 3 levels, 20 modules, 120 topics. Every topic starts from an everyday example — read them all here to get a feel for the journey.',
      }),
      h('div', { class: 'chip-row', attrs: { role: 'group', 'aria-label': 'Filter by track' } }, chips),
      status,
      body,
    ),
    aside: [
      tableOfContents(LEVELS.map((l) => ({ id: `level-${l.id}`, title: l.name }))),
      asideBlock('Available now', h('p', { class: 'aside-text' }, `${built} of ${ALL_ENTRIES.length} lessons are built. The rest are labelled “Coming later” with the milestone that adds them.`)),
    ],
  };
}
