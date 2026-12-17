// Generic page for sections a later milestone delivers. It describes what
// is planned, honestly, and offers no non-functional controls.

import { h } from '../dom.js';
import { pageHeader, comingLaterPanel } from '../components.js';
import { NAVIGATION } from '../../data/navigation.js';
import { PLANNED_SECTIONS } from '../../data/build-status.js';

export function render(route) {
  const item = NAVIGATION.flatMap((g) => g.items).find((i) => i.route === route.name);
  const title = item?.label ?? 'Coming later';
  const planned = PLANNED_SECTIONS[route.name];
  return {
    title,
    main: h(
      'div',
      { class: 'page' },
      pageHeader({ eyebrow: 'Not built yet', title }),
      planned && comingLaterPanel(planned),
      h('p', {}, h('a', { class: 'btn btn-secondary', href: '#/' }, 'Back to the dashboard')),
    ),
  };
}
