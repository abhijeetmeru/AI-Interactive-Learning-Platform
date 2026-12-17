// Application entry point: builds the shell (sidebar, top bar, drawers,
// theme) and renders the page for the current hash route.

import { h, replaceChildren } from './modules/dom.js';
import { icon } from './modules/icons.js';
import { startRouter } from './modules/router.js';
import { createSidebar } from './modules/sidebar.js';
import { initTheme, cycleTheme, onThemeChange } from './modules/theme.js';
import { PAGE_LOADERS } from './modules/pages/index.js';
import { loadStatus, isPersistent } from './modules/storage.js';

const $ = (id) => document.getElementById(id);
const els = {
  sidebar: $('sidebar'),
  main: $('main'),
  aside: $('aside'),
  scrim: $('scrim'),
  sidebarToggle: $('sidebar-toggle'),
  asideToggle: $('aside-toggle'),
  themeToggle: $('theme-toggle'),
  skip: $('skip-link'),
  announcer: $('route-announcer'),
};

const SITE_TITLE = 'AI Engineering';
const narrowSidebar = window.matchMedia('(max-width: 899px)');
const narrowAside = window.matchMedia('(max-width: 1199px)');

// ---------- Theme ----------
const THEME_LABELS = { system: ['monitor', 'System theme'], light: ['sun', 'Light theme'], dark: ['moon', 'Dark theme'] };
onThemeChange((mode) => {
  const [iconName, label] = THEME_LABELS[mode];
  replaceChildren(els.themeToggle, icon(iconName), h('span', { class: 'theme-btn-label' }, label));
  els.themeToggle.setAttribute('aria-label', `${label}. Click to change theme.`);
});
initTheme();
els.themeToggle.addEventListener('click', cycleTheme);

// ---------- Sidebar ----------
const sidebar = createSidebar();
els.sidebar.append(sidebar.element);
els.sidebarToggle.append(icon('menu', { size: 20 }));
document.querySelector('.brand-mark')?.append(icon('sparkle', { size: 16 }));
els.asideToggle.append(icon('panel', { size: 20 }));

// ---------- Drawers (narrow screens) ----------
/** @type {null | { panel: HTMLElement, toggle: HTMLElement }} */
let openDrawer = null;

function drawerFor(panel) {
  return panel === els.sidebar
    ? { panel, toggle: els.sidebarToggle, media: narrowSidebar, label: 'navigation' }
    : { panel, toggle: els.asideToggle, media: narrowAside, label: 'page panel' };
}

function openDrawerPanel(panel) {
  closeDrawer({ restoreFocus: false });
  const d = drawerFor(panel);
  if (!d.media.matches) return;
  panel.classList.add('is-open');
  d.toggle.setAttribute('aria-expanded', 'true');
  d.toggle.setAttribute('aria-label', `Close ${d.label}`);
  els.scrim.hidden = false;
  els.main.inert = true;
  openDrawer = d;
  syncDrawerSemantics(); // clear `inert` now, or focus() below is ignored
  panel.querySelector('a, button')?.focus();
}

function closeDrawer({ restoreFocus = true } = {}) {
  if (!openDrawer) return;
  const d = openDrawer;
  d.panel.classList.remove('is-open');
  d.toggle.setAttribute('aria-expanded', 'false');
  d.toggle.setAttribute('aria-label', `Open ${d.label}`);
  els.scrim.hidden = true;
  els.main.inert = false;
  openDrawer = null;
  syncDrawerSemantics();
  if (restoreFocus) d.toggle.focus();
}

function syncDrawerSemantics() {
  // In drawer mode a closed panel is hidden from assistive tech and tab order.
  els.sidebar.inert = narrowSidebar.matches && !els.sidebar.classList.contains('is-open');
  els.aside.inert = narrowAside.matches && !els.aside.classList.contains('is-open');
}

els.sidebarToggle.addEventListener('click', () =>
  openDrawer?.panel === els.sidebar ? closeDrawer() : openDrawerPanel(els.sidebar),
);
els.asideToggle.addEventListener('click', () =>
  openDrawer?.panel === els.aside ? closeDrawer() : openDrawerPanel(els.aside),
);
els.scrim.addEventListener('click', () => closeDrawer());
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && openDrawer) closeDrawer();
});
for (const mq of [narrowSidebar, narrowAside]) {
  mq.addEventListener('change', () => {
    if (openDrawer && !openDrawer.media.matches) closeDrawer({ restoreFocus: false });
    syncDrawerSemantics();
  });
}
syncDrawerSemantics();

// ---------- Skip link ----------
// A button, not href="#main", because "#main" would be read as a route.
els.skip.addEventListener('click', () => {
  const heading = els.main.querySelector('h1');
  (heading ?? els.main).focus();
});

// ---------- Storage notice ----------
function storageNotice() {
  const messages = {
    corrupted: 'Your saved data could not be read, so the app started fresh. A backup copy of the unreadable data was kept.',
    invalid: 'Your saved data was in an unexpected format, so the app started fresh.',
    'newer-version': 'Your saved data was created by a newer version of this app. It has been left untouched, and changes in this tab will not be saved.',
  };
  let text = messages[loadStatus];
  if (!text && !isPersistent) text = 'Your browser is blocking local storage, so settings and progress last only until you close this tab.';
  if (!text) return null;
  const note = h(
    'div',
    { class: 'notice', attrs: { role: 'status' } },
    icon('info'),
    h('p', {}, text),
    h('button', { type: 'button', class: 'icon-btn', attrs: { 'aria-label': 'Dismiss notice' }, onClick: () => note.remove() }, icon('x', { size: 16 })),
  );
  return note;
}
let pendingNotice = storageNotice();

// ---------- Rendering ----------
let renderToken = 0;
let firstRender = true;
let currentView = null;

async function renderRoute(route) {
  const token = ++renderToken;
  closeDrawer({ restoreFocus: false });
  sidebar.setActive(window.location.hash);

  let view;
  try {
    const loader = PAGE_LOADERS[route.name] ?? PAGE_LOADERS['not-found'];
    const page = await loader();
    if (token !== renderToken) return; // a newer navigation started meanwhile
    view = page.render(route);
  } catch (err) {
    console.error(err);
    view = {
      title: 'Something went wrong',
      main: h(
        'div',
        { class: 'page' },
        h('h1', { class: 'page-title', tabIndex: -1 }, 'Something went wrong'),
        h('p', {}, 'This page failed to load. Try reloading. If it keeps happening, the error details are in the browser console.'),
        h('p', {}, h('a', { class: 'btn btn-secondary', href: '#/' }, 'Back to the dashboard')),
      ),
    };
  }

  try {
    currentView?.destroy?.(); // stop timers of the page we are leaving
  } catch (err) {
    console.error(err);
  }
  currentView = view;
  replaceChildren(els.main, pendingNotice, view.main);
  pendingNotice = null;

  const asideContent = (view.aside ?? []).filter(Boolean);
  replaceChildren(els.aside, asideContent);
  els.aside.hidden = asideContent.length === 0;
  els.asideToggle.hidden = asideContent.length === 0;
  document.body.classList.toggle('has-aside', asideContent.length > 0);

  document.title = `${view.title} · ${SITE_TITLE}`;
  if (!firstRender) {
    window.scrollTo(0, 0);
    els.main.querySelector('h1')?.focus({ preventScroll: true });
    els.announcer.textContent = view.title;
  }
  firstRender = false;
}

startRouter(renderRoute);
