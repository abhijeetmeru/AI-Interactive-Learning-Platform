// Level overview: its modules and topic ranges. Lessons are listed here once
// the curriculum data exists (Milestone 3) and become interactive as each
// level is built.

import { h } from '../dom.js';
import { pageHeader, section, comingLaterPanel, asideBlock, tableOfContents, badge } from '../components.js';
import { getLevel, LEVELS } from '../../data/levels.js';
import { PLANNED_SECTIONS } from '../../data/build-status.js';
import { render as renderNotFound } from './not-found.js';

export function render(route) {
  const level = getLevel(route.params.id);
  if (!level) return renderNotFound(route);

  const topicCount = level.modules.reduce((n, m) => n + m.lastTopic - m.firstTopic + 1, 0);
  const first = level.modules[0].firstTopic;
  const last = level.modules.at(-1).lastTopic;
  const index = LEVELS.indexOf(level);

  return {
    title: `${level.name} level`,
    main: h(
      'div',
      { class: 'page' },
      pageHeader({
        eyebrow: `Level ${index + 1} of ${LEVELS.length}`,
        title: `${level.name}: ${level.tagline}`,
        lead: level.description,
        badges: [
          badge(`${level.modules.length} modules`, { iconName: 'layers' }),
          badge(`${topicCount} topics (#${first}–#${last})`, { iconName: 'book' }),
        ],
      }),
      comingLaterPanel({
        milestone: level.milestone,
        summary: `The ${level.name} lessons are built in Milestone ${level.milestone}. The full topic list, with the easy example for each topic, appears in Milestone ${PLANNED_SECTIONS.level.milestone}.`,
      }),
      section(
        { title: 'Modules', intro: 'Modules are taken in order; each builds on the ones before it.' },
        h(
          'ol',
          { class: 'module-list' },
          level.modules.map((m) =>
            h(
              'li',
              { class: 'module-item' },
              h('span', { class: 'module-number', attrs: { 'aria-hidden': 'true' } }, String(m.number)),
              h(
                'div',
                {},
                h('h3', { class: 'module-title' }, `Module ${m.number}: ${m.title}`),
                h('p', { class: 'module-meta' }, `Topics ${m.firstTopic}–${m.lastTopic} · ${m.lastTopic - m.firstTopic + 1} lessons`),
              ),
            ),
          ),
        ),
      ),
    ),
    aside: [
      tableOfContents([{ id: 'modules', title: 'Modules' }]),
      asideBlock(
        'Other levels',
        h(
          'ul',
          { class: 'aside-links' },
          LEVELS.filter((l) => l !== level).map((l) => h('li', {}, h('a', { href: `#/level/${l.id}` }, l.name))),
        ),
      ),
    ],
  };
}
