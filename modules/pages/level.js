// Level overview: its modules and every topic in them.

import { h } from '../dom.js';
import { pageHeader, section, asideBlock, tableOfContents, badge } from '../components.js';
import { topicList } from '../curriculum-view.js';
import { getLevel, LEVELS } from '../../data/levels.js';
import { topicsInModule } from '../../data/curriculum.js';
import { isBuilt } from '../../data/lessons/index.js';
import { render as renderNotFound } from './not-found.js';

export function render(route) {
  const level = getLevel(route.params.id);
  if (!level) return renderNotFound(route);

  const topicCount = level.modules.reduce((n, m) => n + m.lastTopic - m.firstTopic + 1, 0);
  const first = level.modules[0].firstTopic;
  const last = level.modules.at(-1).lastTopic;
  const index = LEVELS.indexOf(level);
  const entries = level.modules.flatMap((m) => topicsInModule(m.number));
  const built = entries.filter((e) => isBuilt(e.id)).length;

  return {
    title: `${level.name} level`,
    main: h(
      'div',
      { class: 'page page-wide' },
      pageHeader({
        eyebrow: `Level ${index + 1} of ${LEVELS.length}`,
        title: `${level.name}: ${level.tagline}`,
        lead: level.description,
        badges: [
          badge(`${level.modules.length} modules`, { iconName: 'layers' }),
          badge(`${topicCount} topics (#${first}–#${last})`, { iconName: 'book' }),
          badge(`${built} available now`, { iconName: 'check' }),
        ],
      }),
      level.modules.map((m) =>
        section({ id: `module-${m.number}`, title: `Module ${m.number}: ${m.title}` }, topicList(topicsInModule(m.number), `Module ${m.number} topics`)),
      ),
    ),
    aside: [
      tableOfContents(level.modules.map((m) => ({ id: `module-${m.number}`, title: `${m.number}. ${m.title}` }))),
      asideBlock(
        'When',
        h('p', { class: 'aside-text' }, `Lessons marked “Coming later” are built in Milestone ${level.milestone}.`),
      ),
      asideBlock('Other levels', h('ul', { class: 'aside-links' }, LEVELS.filter((l) => l !== level).map((l) => h('li', {}, h('a', { href: `#/level/${l.id}` }, l.name))))),
    ],
  };
}
