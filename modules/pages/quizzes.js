// Quizzes: every built lesson's knowledge check in one place, with your best
// score. Taking a quiz here is the same component as at the end of the lesson.

import { h, replaceChildren } from '../dom.js';
import { pageHeader, trackBadge, badge } from '../components.js';
import { renderQuiz } from '../lesson/quiz.js';
import { exerciseContext, createExerciseHost } from '../exercise-host.js';
import { LESSON_LOADERS, loadLesson } from '../../data/lessons/index.js';
import { getEntry } from '../../data/curriculum.js';
import { TRACKS } from '../../data/tracks.js';
import { quizResult } from '../progress.js';

const STATUS = [['all', 'All'], ['todo', 'Not taken'], ['taken', 'Taken'], ['perfect', 'Perfect score']];

export function quizStatus(result) {
  if (!result) return 'todo';
  return result.best >= result.total ? 'perfect' : 'taken';
}

export function summarise(rows) {
  const taken = rows.filter((r) => r.result);
  const pct = taken.length ? Math.round((taken.reduce((n, r) => n + r.result.best / r.result.total, 0) / taken.length) * 100) : null;
  return { total: rows.length, taken: taken.length, averageBestPercent: pct };
}

export function render() {
  const host = createExerciseHost();
  const filters = { track: 'all', status: 'all' };
  let rows = [];
  const list = h('ul', { class: 'practice-list', attrs: { 'aria-label': 'Quizzes' } });
  const summary = h('p', { class: 'muted', attrs: { 'aria-live': 'polite' } });

  const trackSel = h('select', { class: 'pg-select', attrs: { 'aria-label': 'Track' } }, [['all', 'All tracks'], ...TRACKS.map((t) => [t.id, t.name])].map(([v, t]) => h('option', { value: v }, t)));
  const statusButtons = STATUS.map(([v, t]) => {
    const b = h('button', { type: 'button', class: 'chip', attrs: { 'aria-pressed': String(filters.status === v) } }, t);
    b.addEventListener('click', () => {
      filters.status = v;
      statusButtons.forEach((x, i) => x.setAttribute('aria-pressed', String(STATUS[i][0] === v)));
      draw();
    });
    return b;
  });
  trackSel.addEventListener('change', () => {
    filters.track = trackSel.value;
    draw();
  });

  function row(r) {
    const holder = h('div', { class: 'practice-body', hidden: true });
    const best = h('span', { class: 'badge badge-neutral' });
    const syncBest = () => {
      const res = quizResult(r.lesson.id);
      best.textContent = res ? `Best ${res.best} / ${res.total}` : 'Not taken';
      updateSummary();
    };
    syncBest();
    const btn = h('button', { type: 'button', class: 'btn btn-secondary btn-sm', attrs: { 'aria-expanded': 'false' } }, 'Take the quiz');
    let built = false;
    btn.addEventListener('click', () => {
      const open = holder.hidden;
      holder.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      btn.textContent = open ? 'Close' : 'Take the quiz';
      if (open && !built) {
        built = true;
        const ctx = exerciseContext({ id: r.lesson.id, terms: r.terms, host, onQuiz: syncBest });
        replaceChildren(holder, renderQuiz(r.lesson, ctx));
      }
    });
    return h(
      'li',
      { class: 'practice-row', dataset: { track: r.lesson.track } },
      h('div', { class: 'practice-head' }, h('span', { class: 'practice-title' }, r.title), trackBadge(r.lesson.track), h('span', { class: 'badge badge-neutral' }, `${r.lesson.quiz.length} questions`), best, btn),
      h('p', { class: 'practice-lesson muted' }, 'Lesson: ', h('a', { href: `#/lesson/${r.lesson.id}` }, r.lesson.title)),
      holder,
    );
  }

  function updateSummary() {
    for (const r of rows) r.result = quizResult(r.lesson.id);
    const s = summarise(rows);
    summary.textContent = `${s.taken} of ${s.total} quizzes taken${s.averageBestPercent === null ? '' : ` · average best score ${s.averageBestPercent}%`}`;
  }

  function draw() {
    updateSummary();
    const shown = rows.filter((r) => (filters.track === 'all' || r.lesson.track === filters.track) && (filters.status === 'all' || quizStatus(r.result) === filters.status));
    replaceChildren(list, shown.length === 0 ? h('li', { class: 'muted' }, 'No quizzes match these filters.') : shown.map(row));
  }

  const main = h(
    'div',
    { class: 'page page-wide' },
    pageHeader({ eyebrow: 'Build & practice', title: 'Quizzes', lead: 'A short knowledge check for every lesson. Each answer is explained, right or wrong, and your best score is saved in this browser.', badges: [badge('Scores saved locally', { iconName: 'check' })] }),
    h('p', { class: 'muted' }, 'Loading quizzes…'),
  );
  const loading = main.lastChild;
  Promise.all(
    Object.keys(LESSON_LOADERS).map(async (id) => {
      const lesson = await loadLesson(id);
      const e = getEntry(id);
      return { lesson, title: e?.topic ? `#${e.topic} ${lesson.title}` : lesson.title, terms: new Map(lesson.keyTerms.map((t) => [t.term.toLowerCase(), t.definition])), result: null };
    }),
  )
    .then((loaded) => {
      rows = loaded.filter((r) => r.lesson.quiz?.length).sort((a, b) => (getEntry(a.lesson.id)?.topic ?? 0) - (getEntry(b.lesson.id)?.topic ?? 0));
      loading.remove();
      main.append(h('div', { class: 'practice-filters' }, h('div', { class: 'filter-group', attrs: { role: 'group', 'aria-label': 'Status' } }, h('span', { class: 'filter-label' }, 'Status'), h('div', { class: 'chip-row' }, statusButtons)), h('div', { class: 'filter-group' }, h('span', { class: 'filter-label' }, 'Track'), trackSel)), summary, list);
      draw();
    })
    .catch((err) => {
      console.error(err);
      replaceChildren(loading, `Quizzes failed to load: ${err.message}`);
    });
  return { title: 'Quizzes', main, destroy: () => host.destroy() };
}
