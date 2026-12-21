// Glossary: every key term from every lesson, searchable, with its definition,
// the lesson that introduces it (and that lesson's easy example), and any other
// lesson that defines it in its own words. Built from data/glossary.js, which
// scripts/build-glossary.mjs generates from the lessons.

import { h, replaceChildren } from '../dom.js';
import { icon } from '../icons.js';
import { pageHeader, trackBadge } from '../components.js';
import { debounce } from '../form.js';
import { GLOSSARY } from '../../data/glossary.js';
import { searchGlossary, lettersIn } from '../../engine/glossary.js';
import { getEntry } from '../../data/curriculum.js';
import { TRACKS } from '../../data/tracks.js';

const PAGE_SIZE = 60;

const lessonName = (id) => {
  const e = getEntry(id);
  return e ? (e.topic ? `#${e.topic} ${e.title}` : e.title) : id;
};

function entryView(entry) {
  const [first, ...more] = entry.definitions;
  const intro = getEntry(entry.lessons[0]);
  const others = entry.lessons.slice(1);
  return h(
    'li',
    { class: 'gl-entry', dataset: { track: entry.track }, id: `term-${entry.key.replace(/[^a-z0-9]+/g, '-')}` },
    h('div', { class: 'gl-head' }, h('h3', { class: 'gl-term' }, entry.term), trackBadge(entry.track)),
    h('p', { class: 'gl-def' }, first.definition),
    h(
      'p',
      { class: 'gl-from muted' },
      'Introduced in ',
      h('a', { href: `#/lesson/${entry.lessons[0]}` }, lessonName(entry.lessons[0])),
      intro?.easyExample && h('span', { class: 'gl-example' }, ` · Easy example: ${intro.easyExample}`),
    ),
    others.length > 0 &&
      h(
        'p',
        { class: 'gl-also muted' },
        'Also in ',
        others.flatMap((id, i) => [i > 0 && ', ', h('a', { href: `#/lesson/${id}` }, lessonName(id))]),
      ),
    more.length > 0 &&
      h(
        'details',
        { class: 'gl-more' },
        h('summary', {}, more.length === 1 ? 'Another lesson words it differently' : `${more.length} other lessons word it differently`),
        h('ul', {}, more.map((d) => h('li', {}, h('a', { href: `#/lesson/${d.lesson}` }, lessonName(d.lesson)), ': ', d.definition))),
      ),
  );
}

export function render(route) {
  const state = { query: route.query.q ?? '', track: route.query.track ?? '', letter: '' };
  let shown = PAGE_SIZE;

  const search = h('input', { type: 'search', class: 'gl-search', value: state.query, placeholder: 'Search terms and definitions', attrs: { 'aria-label': 'Search the glossary', autocomplete: 'off' } });
  const trackSel = h('select', { class: 'pg-select', attrs: { 'aria-label': 'Track' } }, [['', 'All tracks'], ...TRACKS.map((t) => [t.id, t.name])].map(([v, t]) => h('option', { value: v, selected: v === state.track }, t)));
  const letters = lettersIn(GLOSSARY);
  const letterButtons = ['', ...letters].map((l) => {
    const b = h('button', { type: 'button', class: 'chip gl-letter', attrs: { 'aria-pressed': String(state.letter === l), 'aria-label': l ? `Terms starting with ${l === '#' ? 'a digit or symbol' : l}` : 'All letters' } }, l || 'All');
    b.addEventListener('click', () => {
      state.letter = l;
      letterButtons.forEach((x, i) => x.setAttribute('aria-pressed', String(['', ...letters][i] === l)));
      shown = PAGE_SIZE;
      draw();
    });
    return b;
  });
  const count = h('p', { class: 'muted', attrs: { role: 'status', 'aria-live': 'polite' } });
  const list = h('ul', { class: 'gl-list', attrs: { 'aria-label': 'Glossary terms' } });
  const more = h('button', { type: 'button', class: 'btn btn-secondary', hidden: true }, 'Show more terms');
  const empty = h('div', { class: 'empty-state', hidden: true }, h('p', {}, 'No term matches.'), h('p', { class: 'muted' }, 'Try a shorter word, another track, or All letters.'));

  function draw() {
    const results = searchGlossary(GLOSSARY, state);
    count.textContent = `${results.length} of ${GLOSSARY.length} terms`;
    empty.hidden = results.length > 0;
    replaceChildren(list, results.slice(0, shown).map(entryView));
    more.hidden = results.length <= shown;
  }
  const syncUrl = () => {
    const params = new URLSearchParams();
    if (state.query) params.set('q', state.query);
    if (state.track) params.set('track', state.track);
    history.replaceState(null, '', `#/glossary${params.size ? `?${params}` : ''}`);
  };
  search.addEventListener(
    'input',
    debounce(() => {
      state.query = search.value;
      shown = PAGE_SIZE;
      syncUrl();
      draw();
    }, 150),
  );
  trackSel.addEventListener('change', () => {
    state.track = trackSel.value;
    shown = PAGE_SIZE;
    syncUrl();
    draw();
  });
  more.addEventListener('click', () => {
    shown += PAGE_SIZE;
    draw();
  });
  draw();

  return {
    title: 'Glossary',
    main: h(
      'div',
      { class: 'page' },
      pageHeader({
        eyebrow: 'Review',
        title: 'Glossary',
        lead: 'Every key term in the course with its one-line definition, the lesson that introduces it and that lesson\u2019s easy example. The same definitions appear when you hover or focus a term inside a lesson.',
      }),
      h('div', { class: 'gl-tools' }, h('label', { class: 'gl-search-wrap' }, icon('search', { size: 16 }), search), trackSel),
      h('div', { class: 'chip-row gl-letters', attrs: { role: 'group', 'aria-label': 'Filter by first letter' } }, letterButtons),
      count,
      list,
      empty,
      more,
    ),
  };
}
