// Visual Playground: every interactive visualization in one place, as tabs.
// The selected tab is kept in the URL (?viz=…) so refresh and sharing work.

import { h, replaceChildren } from '../dom.js';
import { pageHeader, asideBlock } from '../components.js';
import { VISUALIZATIONS } from './visualizations-registry.js';

export function render(route) {
  const requested = route.query.viz;
  let activeId = VISUALIZATIONS.some((v) => v.id === requested) ? requested : VISUALIZATIONS[0].id;
  let mounted = null;
  const panel = h('div', { class: 'tab-panel', attrs: { role: 'tabpanel', tabindex: '0' } });

  const tabs = VISUALIZATIONS.map((v) =>
    h(
      'button',
      {
        type: 'button',
        class: 'tab',
        id: `tab-${v.id}`,
        attrs: { role: 'tab', 'aria-controls': 'viz-panel' },
        onClick: () => select(v.id, { focus: false }),
      },
      v.title,
    ),
  );
  panel.id = 'viz-panel';

  const tablist = h(
    'div',
    {
      class: 'tablist',
      attrs: { role: 'tablist', 'aria-label': 'Visualizations' },
      onKeydown: (e) => {
        const i = VISUALIZATIONS.findIndex((v) => v.id === activeId);
        let next = null;
        if (e.key === 'ArrowRight') next = (i + 1) % VISUALIZATIONS.length;
        else if (e.key === 'ArrowLeft') next = (i - 1 + VISUALIZATIONS.length) % VISUALIZATIONS.length;
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = VISUALIZATIONS.length - 1;
        if (next !== null) {
          e.preventDefault();
          select(VISUALIZATIONS[next].id, { focus: true });
        }
      },
    },
    tabs,
  );

  const desc = h('p', { class: 'tab-desc' });

  async function select(id, { focus }) {
    activeId = id;
    VISUALIZATIONS.forEach((v, i) => {
      const on = v.id === id;
      tabs[i].setAttribute('aria-selected', String(on));
      tabs[i].tabIndex = on ? 0 : -1;
      if (on && focus) tabs[i].focus();
    });
    panel.setAttribute('aria-labelledby', `tab-${id}`);
    const v = VISUALIZATIONS.find((x) => x.id === id);
    desc.textContent = v.description;
    history.replaceState(null, '', `#/visual-playground?viz=${id}`);
    mounted?.destroy?.();
    mounted = null;
    const host = h('div', { class: 'viz-host' });
    replaceChildren(panel, host);
    try {
      mounted = await v.mount(host);
    } catch (err) {
      console.error(err);
      replaceChildren(host, h('p', { class: 'field-error' }, `This visualization failed to load: ${err.message}`));
    }
  }

  const main = h(
    'div',
    { class: 'page page-wide' },
    pageHeader({
      eyebrow: 'Build & practice',
      title: 'Visual Playground',
      lead: 'Every visualization runs the real algorithm in your browser and records each step. Play, pause or step through it, and change the input to see what happens.',
    }),
    tablist,
    desc,
    panel,
  );
  queueMicrotask(() => select(activeId, { focus: false }));

  return {
    title: 'Visual Playground',
    main,
    destroy: () => mounted?.destroy?.(),
    aside: [
      asideBlock(
        'Keyboard',
        h(
          'ul',
          { class: 'kbd-list' },
          h('li', {}, h('kbd', {}, 'Space'), ' play / pause'),
          h('li', {}, h('kbd', {}, '←'), ' ', h('kbd', {}, '→'), ' previous / next step'),
          h('li', {}, h('kbd', {}, 'R'), ' reset'),
        ),
        h('p', { class: 'aside-text' }, 'Shortcuts work when the visualization has focus (click it or Tab to it).'),
      ),
      asideBlock('More coming', h('p', { class: 'aside-text' }, 'Attention, KV cache, retrieval pipelines, agents, evals and serving simulators arrive with their lessons.')),
    ],
  };
}
