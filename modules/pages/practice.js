// Practice: every exercise in the built lessons, plus the Attack & defend
// challenges, in one filterable list. Opening an item shows the same exercise
// component the lesson uses (hints, solution on request, sandboxed checks).

import { h, replaceChildren } from '../dom.js';
import { icon } from '../icons.js';
import { pageHeader, trackBadge, badge } from '../components.js';
import { renderExercise } from '../lesson/exercises.js';
import { renderChallenge } from '../attack-defend-widget.js';
import { createExerciseHost, exerciseContext } from '../exercise-host.js';
import { LESSON_LOADERS, loadLesson } from '../../data/lessons/index.js';
import { getEntry } from '../../data/curriculum.js';
import { TRACKS } from '../../data/tracks.js';
import { CHALLENGES } from '../../exercises/attack-defend.js';
import { isExerciseSolved } from '../progress.js';

const TYPES = [['all', 'All types'], ['predict', 'Predict'], ['calculate', 'Calculate'], ['build', 'Build'], ['fix-bug', 'Fix the bug'], ['design', 'Design'], ['attack-defend', 'Attack & defend']];
const LEVELS = [['all', 'Any level'], ['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']];
const STATUS = [['all', 'All'], ['todo', 'To do'], ['solved', 'Solved']];
const PAGE_SIZE = 40;

export function filterItems(items, f) {
  return items.filter((i) => (f.type === 'all' || i.type === f.type) && (f.level === 'all' || i.difficulty === f.level) && (f.track === 'all' || i.track === f.track) && (f.status === 'all' || (f.status === 'solved') === i.solved()));
}

export function render() {
  const host = createExerciseHost();
  const list = h('ul', { class: 'practice-list', attrs: { 'aria-label': 'Exercises' } });
  const count = h('p', { class: 'muted', attrs: { 'aria-live': 'polite' } });
  const more = h('button', { type: 'button', class: 'btn btn-secondary', hidden: true }, 'Show more');
  const filters = { type: 'all', level: 'all', track: 'all', status: 'all' };
  let items = [];
  let shown = PAGE_SIZE;

  const chipGroup = (label, key, options) => {
    const buttons = options.map(([value, text]) => {
      const b = h('button', { type: 'button', class: 'chip', attrs: { 'aria-pressed': String(filters[key] === value) } }, text);
      b.addEventListener('click', () => {
        filters[key] = value;
        buttons.forEach((x, i) => x.setAttribute('aria-pressed', String(options[i][0] === value)));
        shown = PAGE_SIZE;
        draw();
      });
      return b;
    });
    return h('div', { class: 'filter-group', attrs: { role: 'group', 'aria-label': label } }, h('span', { class: 'filter-label' }, label), h('div', { class: 'chip-row' }, buttons));
  };
  const trackSel = h('select', { class: 'pg-select', attrs: { 'aria-label': 'Track' } }, [['all', 'All tracks'], ...TRACKS.map((t) => [t.id, t.name])].map(([v, t]) => h('option', { value: v }, t)));
  trackSel.addEventListener('change', () => {
    filters.track = trackSel.value;
    shown = PAGE_SIZE;
    draw();
  });

  function row(item) {
    const holder = h('div', { class: 'practice-body', hidden: true });
    const solvedMark = h('span', { class: 'ex-solved', hidden: !item.solved() }, icon('check', { size: 14 }), 'Solved');
    const btn = h('button', { type: 'button', class: 'btn btn-secondary btn-sm', attrs: { 'aria-expanded': 'false' } }, 'Open');
    let built = false;
    btn.addEventListener('click', () => {
      const open = holder.hidden;
      holder.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      btn.textContent = open ? 'Close' : 'Open';
      if (open && !built) {
        built = true;
        replaceChildren(
          holder,
          item.build(() => {
            solvedMark.hidden = !item.solved();
            updateCount();
          }),
        );
      }
    });
    return h(
      'li',
      { class: 'practice-row', dataset: { track: item.track } },
      h('div', { class: 'practice-head' }, h('span', { class: `badge badge-diff badge-${item.difficulty}` }, item.difficulty[0].toUpperCase() + item.difficulty.slice(1)), h('span', { class: 'badge badge-neutral' }, TYPES.find(([t]) => t === item.type)[1]), h('span', { class: 'practice-title' }, item.title), trackBadge(item.track), solvedMark, btn),
      h('p', { class: 'practice-lesson muted' }, 'From ', h('a', { href: `#/lesson/${item.lessonId}` }, item.lessonTitle)),
      holder,
    );
  }

  function updateCount() {
    const matching = filterItems(items, filters);
    const solvedCount = items.filter((i) => i.solved()).length;
    count.textContent = `Showing ${Math.min(shown, matching.length)} of ${matching.length} matching exercises · ${solvedCount} of ${items.length} solved`;
  }

  function draw() {
    const matching = filterItems(items, filters);
    updateCount();
    replaceChildren(list, matching.length === 0 ? h('li', { class: 'muted' }, 'No exercises match these filters.') : matching.slice(0, shown).map(row));
    more.hidden = matching.length <= shown;
  }
  more.addEventListener('click', () => {
    shown += PAGE_SIZE;
    draw();
  });

  const main = h(
    'div',
    { class: 'page page-wide' },
    pageHeader({
      eyebrow: 'Build & practice',
      title: 'Practice',
      lead: 'Predict, calculate, build, fix the bug, design — and attack and defend a simulated assistant. Every answer is checked automatically; hints are free and solutions are on request.',
      badges: [badge('Checked offline', { iconName: 'check' })],
    }),
    h('p', { class: 'muted' }, 'Loading exercises…'),
  );
  const loading = main.lastChild;

  Promise.all(
    Object.keys(LESSON_LOADERS).map(async (id) => {
      const lesson = await loadLesson(id);
      const terms = new Map(lesson.keyTerms.map((t) => [t.term.toLowerCase(), t.definition]));
      return lesson.exercises.map((ex) => ({
        id: ex.id,
        type: ex.type,
        difficulty: ex.difficulty,
        title: ex.title,
        track: lesson.track,
        lessonId: lesson.id,
        lessonTitle: getEntry(lesson.id)?.topic ? `#${getEntry(lesson.id).topic} ${lesson.title}` : lesson.title,
        solved: () => isExerciseSolved(ex.id),
        build: (onSolved) => renderExercise(ex, exerciseContext({ id: lesson.id, terms, host, onSolved })),
      }));
    }),
  ).then((groups) => {
    const challenges = CHALLENGES.map((c) => ({
      id: c.id,
      type: 'attack-defend',
      difficulty: c.difficulty,
      title: c.title,
      track: 'security',
      lessonId: c.lesson,
      lessonTitle: getEntry(c.lesson)?.title ?? c.lesson,
      solved: () => isExerciseSolved(c.id),
      build: (onSolved) => renderChallenge(c, { onSolved }),
    }));
    items = [...groups.flat(), ...challenges];
    loading.remove();
    main.append(
      h('div', { class: 'practice-filters' }, chipGroup('Type', 'type', TYPES), chipGroup('Difficulty', 'level', LEVELS), chipGroup('Status', 'status', STATUS), h('div', { class: 'filter-group' }, h('span', { class: 'filter-label' }, 'Track'), trackSel)),
      count,
      list,
      more,
    );
    draw();
  }).catch((err) => {
    console.error(err);
    replaceChildren(loading, `Exercises failed to load: ${err.message}`);
  });

  return { title: 'Practice', main, destroy: () => host.destroy() };
}
