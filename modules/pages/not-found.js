import { h } from '../dom.js';
import { pageHeader } from '../components.js';

export function render(route) {
  return {
    title: 'Page not found',
    main: h(
      'div',
      { class: 'page' },
      pageHeader({
        eyebrow: 'Error 404',
        title: 'Page not found',
        lead: `There is no page at "${route.path}". The link may be mistyped, or the page may not exist yet.`,
      }),
      h('p', {}, h('a', { class: 'btn btn-primary', href: '#/' }, 'Go to the dashboard')),
    ),
  };
}
