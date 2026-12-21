// Left sidebar navigation, built from data/navigation.js. The Curriculum group
// is a collapsible menu: each level opens to its overview link and numbered
// modules with a lessons-done count, and each module opens to its lessons.
// The level and module holding the current page open by themselves.

import { h } from './dom.js';
import { icon } from './icons.js';
import { buildHash, parseRoute } from './router.js';
import { getState, subscribe } from './storage.js';
import { NAVIGATION } from '../data/navigation.js';
import { LEVELS } from '../data/levels.js';
import { topicsInModule } from '../data/curriculum.js';
import { isBuilt } from '../data/lessons/index.js';
import { PLANNED_SECTIONS, CURRENT_MILESTONE } from '../data/build-status.js';
import { buildCurriculumMenu, locateInMenu, defaultOpenLevel, progressLabel } from '../engine/curriculum-menu.js';

/** Routes that are entirely "coming later" get a small "Soon" tag. */
function isComingLater(routeName) {
  const planned = PLANNED_SECTIONS[routeName];
  return Boolean(planned) && planned.milestone > CURRENT_MILESTONE;
}

const menuFor = (state) => buildCurriculumMenu(LEVELS, topicsInModule, isBuilt, state.progress.lessons);

/** A button that shows or hides the element with id `controls`. */
function disclosure(className, controls, children, onToggle) {
  const button = h(
    'button',
    { type: 'button', class: ['nav-disclosure', className], attrs: { 'aria-expanded': 'false', 'aria-controls': controls } },
    children,
    icon('chevron', { size: 16, className: 'nav-chevron' }),
  );
  button.addEventListener('click', () => onToggle(button.getAttribute('aria-expanded') !== 'true'));
  return button;
}

function setOpen(button, panel, open) {
  button.setAttribute('aria-expanded', String(open));
  panel.hidden = !open;
}

/** @param {HTMLAnchorElement[]} links collects every link so setActive can mark the current one */
function createCurriculumMenu(links) {
  const menu = menuFor(getState());
  const levelParts = new Map(); // level id → { button, panel }
  const moduleParts = new Map(); // module number → { button, panel, pill, label }
  const lessonParts = new Map(); // lesson id → { mark, status }

  const element = h(
    'ul',
    { class: 'curriculum' },
    menu.map((level) => {
      const levelPanelId = `curriculum-${level.id}`;
      const overview = h('a', { class: 'nav-link curriculum-overview', href: buildHash('level', { id: level.id }) }, `${level.name} overview`);
      links.push(overview);
      const panel = h(
        'div',
        { class: 'curriculum-branch', id: levelPanelId, hidden: true },
        overview,
        h(
          'ol',
          { class: 'curriculum-modules', attrs: { 'aria-label': `${level.name} modules` } },
          level.modules.map((m) => {
            const lessonsId = `curriculum-module-${m.number}`;
            const pill = h('span', { class: 'progress-pill', attrs: { 'aria-hidden': 'true' } }, `${m.done}/${m.total}`);
            const label = h('span', { class: 'visually-hidden' }, `, ${progressLabel(m.done, m.total)}`);
            const lessonList = h(
              'ol',
              { class: 'curriculum-lessons', id: lessonsId, hidden: true },
              m.lessons.map((lesson) => {
                const mark = h('span', { class: ['lesson-mark', lesson.done && 'is-done'], attrs: { 'aria-hidden': 'true' } }, icon('check', { size: 12 }));
                const status = h('span', { class: 'visually-hidden' }, lesson.done ? ' (completed)' : '');
                lessonParts.set(lesson.id, { mark, status });
                if (!lesson.built) {
                  // Unbuilt lessons are not links (DECISIONS: "Unbuilt topics").
                  return h(
                    'li',
                    {},
                    h('span', { class: 'curriculum-lesson is-later' }, mark, h('span', { class: 'nav-label' }, lesson.title), h('span', { class: 'nav-soon' }, 'Later')),
                  );
                }
                const link = h('a', { class: 'nav-link curriculum-lesson', href: buildHash('lesson', { id: lesson.id }) }, mark, h('span', { class: 'nav-label' }, lesson.title), status);
                links.push(link);
                return h('li', {}, link);
              }),
            );
            const button = disclosure(
              'module-toggle',
              lessonsId,
              [
                h('span', { class: 'module-num', attrs: { 'aria-hidden': 'true' } }, m.label),
                h('span', { class: 'visually-hidden' }, `Module ${m.number}: `),
                h('span', { class: 'module-title' }, m.title),
                pill,
                label,
              ],
              (open) => setOpen(button, lessonList, open),
            );
            moduleParts.set(m.number, { button, panel: lessonList, pill, label });
            return h('li', { class: 'curriculum-module' }, button, lessonList);
          }),
        ),
      );
      const button = disclosure(
        'level-toggle',
        levelPanelId,
        [icon(level.icon, { size: 20, className: 'level-icon' }), h('span', { class: 'level-name' }, level.name)],
        (open) => setOpen(button, panel, open),
      );
      levelParts.set(level.id, { button, panel });
      return h('li', { class: 'curriculum-level' }, button, panel);
    }),
  );

  /** Open the level (and module) that holds a route. Never closes anything. */
  function reveal(route, { fallback = false } = {}) {
    const current = menuFor(getState());
    const spot = locateInMenu(current, route);
    const levelId = spot?.levelId ?? (fallback ? defaultOpenLevel(current) : null);
    const level = levelId ? levelParts.get(levelId) : null;
    if (level) setOpen(level.button, level.panel, true);
    const mod = spot?.moduleNumber != null ? moduleParts.get(spot.moduleNumber) : null;
    if (mod) setOpen(mod.button, mod.panel, true);
  }

  /** Refresh counts and ticks after progress changes. */
  function refresh(state) {
    for (const level of menuFor(state)) {
      for (const m of level.modules) {
        const parts = moduleParts.get(m.number);
        parts.pill.textContent = `${m.done}/${m.total}`;
        parts.label.textContent = `, ${progressLabel(m.done, m.total)}`;
        for (const lesson of m.lessons) {
          const { mark, status } = lessonParts.get(lesson.id);
          mark.classList.toggle('is-done', lesson.done);
          status.textContent = lesson.done ? ' (completed)' : '';
        }
      }
    }
  }

  subscribe(refresh);
  return { element, reveal };
}

/** @returns {{ element: HTMLElement, setActive: (hash: string) => void }} */
export function createSidebar() {
  const links = [];
  let curriculum = null;
  const element = h(
    'nav',
    { class: 'sidebar-nav', attrs: { 'aria-label': 'Main' } },
    NAVIGATION.map((group) => {
      if (group.curriculum) {
        curriculum = createCurriculumMenu(links);
        return h('div', { class: 'nav-group nav-group-curriculum' }, h('p', { class: 'nav-heading' }, group.heading), curriculum.element);
      }
      return h(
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
      );
    }),
  );

  let first = true;
  function setActive(hash) {
    const current = hash === '' || hash === '#' ? '#/' : hash.split('?')[0];
    for (const link of links) {
      if (link.getAttribute('href') === current) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    // The current page's level and module open; on first load a page outside
    // the curriculum opens the level with the learner's next unfinished lesson.
    curriculum?.reveal(parseRoute(hash), { fallback: first });
    first = false;
  }

  return { element, setActive };
}
