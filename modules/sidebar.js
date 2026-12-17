// Left sidebar navigation, built from data/navigation.js.

import { h } from './dom.js';
import { icon } from './icons.js';
import { buildHash } from './router.js';
import { NAVIGATION } from '../data/navigation.js';
import { PLANNED_SECTIONS, CURRENT_MILESTONE } from '../data/build-status.js';

/** Routes that are entirely "coming later" get a small "Soon" tag. */
function isComingLater(routeName) {
  const planned = PLANNED_SECTIONS[routeName];
  return Boolean(planned) && planned.milestone > CURRENT_MILESTONE && routeName !== 'level' && routeName !== 'track';
}

/** @returns {{ element: HTMLElement, setActive: (hash: string) => void }} */
export function createSidebar() {
  const links = [];
  const element = h(
    'nav',
    { class: 'sidebar-nav', attrs: { 'aria-label': 'Main' } },
    NAVIGATION.map((group) =>
      h(
        'div',
        { class: 'nav-group' },
        h('p', { class: 'nav-heading' }, group.heading),
        h(
          'ul',
          { class: 'nav-list' },
          group.items.map((item) => {
            const href = buildHash(item.route, item.params);
            const link = h(
              'a',
              { class: 'nav-link', href, dataset: item.track ? { track: item.track } : {} },
              item.track ? h('span', { class: 'track-dot', attrs: { 'aria-hidden': 'true' } }) : icon(item.icon),
              h('span', { class: 'nav-label' }, item.label),
              isComingLater(item.route) && h('span', { class: 'nav-soon' }, 'Soon', h('span', { class: 'visually-hidden' }, ' — coming in a later milestone')),
            );
            links.push(link);
            return h('li', {}, link);
          }),
        ),
      ),
    ),
  );

  function setActive(hash) {
    const current = hash === '' || hash === '#' ? '#/' : hash.split('?')[0];
    for (const link of links) {
      if (link.getAttribute('href') === current) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }

  return { element, setActive };
}
