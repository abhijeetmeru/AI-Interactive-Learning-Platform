// The single lesson renderer: draws any lesson object from data/lessons/
// (sections A–L), plus the right panel (contents, progress, key terms,
// related lessons, "checked against" note). Unbuilt topics show a
// "Coming later" page with their easy example.

import { h, replaceChildren } from '../dom.js';
import { icon } from '../icons.js';
import { pageHeader, comingLaterPanel, trackBadge, badge, asideBlock, tableOfContents } from '../components.js';
import { renderBlock, renderInline } from '../lesson/blocks.js';
import { renderExercises } from '../lesson/exercises.js';
import { renderQuiz } from '../lesson/quiz.js';
import { mountPlayground } from '../playground-widget.js';
import { createSandbox } from '../../playground/sandbox.js';
import { VISUALIZATIONS } from './visualizations-registry.js';
import { SECTIONS } from '../../engine/lesson-schema.js';
import { getEntry, ALL_ENTRIES } from '../../data/curriculum.js';
import { getLevel } from '../../data/levels.js';
import { getTrack } from '../../data/tracks.js';
import { isBuilt, loadLesson } from '../../data/lessons/index.js';
import { recordVisit, setLessonComplete, isLessonComplete, isExerciseSolved, quizResult, toggleBookmark, isBookmarked } from '../progress.js';
import { render as renderNotFound } from './not-found.js';

function moduleTitle(entry) {
  const m = getLevel(entry.level).modules.find((x) => x.number === entry.module);
  return `Module ${m.number}: ${m.title}`;
}

function lessonLink(id) {
  const e = getEntry(id);
  if (!e) return null;
  const label = e.topic ? `#${e.topic} ${e.title}` : e.title;
  return isBuilt(id)
    ? h('a', { href: `#/lesson/${id}`, dataset: { track: e.track }, class: 'track-link' }, h('span', { class: 'track-dot', attrs: { 'aria-hidden': 'true' } }), label)
    : h('span', { class: 'track-link is-later', dataset: { track: e.track }, title: 'Coming later' }, h('span', { class: 'track-dot', attrs: { 'aria-hidden': 'true' } }), label, h('span', { class: 'nav-soon' }, 'later'));
}

function renderComingLater(entry) {
  const level = getLevel(entry.level);
  return {
    title: entry.title,
    main: h(
      'div',
      { class: 'page', dataset: { track: entry.track } },
      pageHeader({
        eyebrow: `${level.name} · ${moduleTitle(entry)}`,
        title: entry.title,
        badges: [trackBadge(entry.track), entry.topic ? badge(`Topic ${entry.topic} of 120`) : badge('Orientation')],
      }),
      h('div', { class: 'easy-example-card' }, h('p', { class: 'eyebrow' }, 'Easy example'), h('p', {}, entry.easyExample)),
      comingLaterPanel({ milestone: level.milestone, summary: `This lesson is written in Milestone ${level.milestone}, with its visualization, code, exercises and quiz.` }),
      h('p', {}, h('a', { class: 'btn btn-secondary', href: '#/roadmap' }, 'Back to the roadmap')),
    ),
  };
}

export function render(route) {
  const entry = getEntry(route.params.id);
  if (!entry) return renderNotFound(route);
  if (!isBuilt(entry.id)) return renderComingLater(entry);

  const disposers = [];
  const main = h('div', { class: 'page lesson', dataset: { track: entry.track } }, h('p', { class: 'muted' }, 'Loading lesson…'));
  const asideHost = [h('div', { class: 'lesson-aside' })];
  const view = { title: entry.title, main, aside: asideHost, destroy: () => disposers.forEach((d) => d()) };

  loadLesson(entry.id)
    .then((lesson) => build(lesson))
    .catch((err) => {
      console.error(err);
      replaceChildren(main, h('p', { class: 'field-error' }, `This lesson failed to load: ${err.message}`));
    });

  function build(lesson) {
    recordVisit(lesson.id);
    const terms = new Map(lesson.keyTerms.map((t) => [t.term.toLowerCase(), t.definition]));

    // One sandbox shared by all code exercises on the page, created on first use.
    let sandbox = null;
    let handler = null;
    const runCode = (code, onEvent) => {
      sandbox ??= createSandbox({ onEvent: (e) => handler?.(e) });
      handler = onEvent;
      return sandbox.run(code);
    };
    disposers.push(() => sandbox?.destroy());

    const progressBox = h('div', {});
    const updateProgress = () => replaceChildren(progressBox, progressSummary(lesson));

    const ctx = {
      lessonId: lesson.id,
      terms,
      runCode,
      onSolved: updateProgress,
      onQuiz: updateProgress,
      mountViz: (id, el, options) => {
        const v = VISUALIZATIONS.find((x) => x.id === id);
        if (!v) return replaceChildren(el, h('p', { class: 'field-error' }, `Unknown visualization "${id}"`));
        Promise.resolve(v.mount(el, options ?? {}))
          .then((m) => m && disposers.push(() => m.destroy?.()))
          .catch((err) => replaceChildren(el, h('p', { class: 'field-error' }, `Visualization failed: ${err.message}`)));
      },
      mountPlayground: (examples, el) => {
        mountPlayground(el, { examples, scope: `lesson:${lesson.id}` })
          .then((w) => disposers.push(() => w.destroy()))
          .catch((err) => replaceChildren(el, h('p', { class: 'field-error' }, `Playground failed: ${err.message}`)));
      },
      renderExercises: () => renderExercises(lesson, ctx),
      renderQuiz: () => renderQuiz(lesson, ctx),
    };

    const level = getLevel(lesson.level);
    const completeBtn = h('button', { type: 'button', class: 'btn btn-primary' });
    const syncComplete = () => {
      const done = isLessonComplete(lesson.id);
      replaceChildren(completeBtn, icon('check', { size: 16 }), done ? 'Completed — mark as not complete' : 'Mark lesson as complete');
      completeBtn.classList.toggle('btn-secondary', done);
      completeBtn.classList.toggle('btn-primary', !done);
      completeBtn.setAttribute('aria-pressed', String(done));
    };
    completeBtn.addEventListener('click', () => {
      setLessonComplete(lesson.id, !isLessonComplete(lesson.id));
      syncComplete();
      updateProgress();
    });
    syncComplete();

    const bookmarkBtn = h('button', { type: 'button', class: 'btn btn-secondary' });
    const syncBookmark = () => {
      const on = isBookmarked(lesson.id);
      replaceChildren(bookmarkBtn, icon('bookmark', { size: 16 }), on ? 'Bookmarked — remove' : 'Bookmark this lesson');
      bookmarkBtn.setAttribute('aria-pressed', String(on));
    };
    bookmarkBtn.addEventListener('click', () => {
      toggleBookmark(lesson.id);
      syncBookmark();
    });
    syncBookmark();

    const idx = ALL_ENTRIES.findIndex((e) => e.id === lesson.id);
    const prev = ALL_ENTRIES[idx - 1];
    const next = ALL_ENTRIES[idx + 1];

    replaceChildren(
      main,
      h(
        'nav',
        { class: 'breadcrumbs', attrs: { 'aria-label': 'Breadcrumb' } },
        h('a', { href: `#/level/${level.id}` }, level.name),
        h('span', { attrs: { 'aria-hidden': 'true' } }, ' › '),
        h('span', {}, moduleTitle(entry)),
      ),
      pageHeader({
        eyebrow: `Topic ${lesson.topic} of 120`,
        title: lesson.title,
        lead: lesson.summary,
        badges: [trackBadge(lesson.track), badge(level.name, { iconName: 'bars' }), badge(`~${lesson.minutes} min`, { iconName: 'clock' })],
      }),
      h('div', { class: 'lesson-actions' }, bookmarkBtn),
      lesson.checked?.length &&
        h(
          'p',
          { class: 'checked-line' },
          icon('check', { size: 14 }),
          `Checked against ${lesson.checked.map((c) => (c.version === 'model card' ? c.subject.split(' (')[0] : `${c.subject.split(' (')[0]} ${c.version}`)).join(', ')} on ${lesson.checked[0].date}.`,
        ),
      h(
        'div',
        { class: 'objectives' },
        h('p', { class: 'objectives-title' }, 'By the end you will be able to'),
        h('ul', {}, lesson.objectives.map((o) => h('li', {}, renderInline(o, ctx)))),
        lesson.prerequisites.length > 0 && h('p', { class: 'prereqs' }, h('strong', {}, 'Before this: '), lesson.prerequisites.map((p, i) => [i ? ', ' : '', lessonLink(p)])),
      ),
      SECTIONS.map((s) =>
        h(
          'section',
          { class: 'lesson-section', id: `sec-${s.key}`, attrs: { 'aria-labelledby': `sec-${s.key}-title` } },
          h('h2', { class: 'section-title', id: `sec-${s.key}-title` }, h('span', { class: 'section-letter', attrs: { 'aria-hidden': 'true' } }, s.letter), s.title),
          lesson.sections[s.key].map((b) => renderBlock(b, ctx)),
        ),
      ),
      h('div', { class: 'lesson-end' }, completeBtn),
      h(
        'nav',
        { class: 'lesson-pager', attrs: { 'aria-label': 'Previous and next lessons' } },
        prev ? h('div', {}, h('span', { class: 'muted' }, 'Previous'), lessonLink(prev.id)) : h('div'),
        next ? h('div', { class: 'pager-next' }, h('span', { class: 'muted' }, 'Next'), lessonLink(next.id)) : h('div'),
      ),
    );

    updateProgress();
    replaceChildren(
      asideHost[0],
      tableOfContents(SECTIONS.map((s) => ({ id: `sec-${s.key}`, title: `${s.letter}. ${s.title}` }))),
      asideBlock('Your progress', progressBox),
      asideBlock('Key terms', h('dl', { class: 'term-list' }, lesson.keyTerms.map((t) => [h('dt', {}, t.term), h('dd', {}, t.definition)])), h('p', {}, h('a', { href: '#/glossary' }, 'Every term in the course: Glossary'))),
      asideBlock('Related lessons', h('ul', { class: 'aside-links related-list' }, lesson.related.map((id) => h('li', {}, lessonLink(id))))),
      lesson.checked?.length &&
        asideBlock(
          'Checked against',
          h(
            'ul',
            { class: 'checked-list' },
            lesson.checked.map((c) =>
              h('li', {}, h('strong', {}, c.subject), h('span', {}, `${c.version} · ${c.date}`), /^https:\/\//.test(c.source) ? h('a', { href: c.source, target: '_blank', rel: 'noopener noreferrer' }, 'Source') : h('span', { class: 'muted' }, c.source)),
            ),
          ),
        ),
    );
  }

  return view;
}

function progressSummary(lesson) {
  const solved = lesson.exercises.filter((e) => isExerciseSolved(e.id)).length;
  const q = quizResult(lesson.id);
  return h(
    'ul',
    { class: 'aside-bullets progress-list' },
    h('li', {}, `Exercises solved: ${solved} / ${lesson.exercises.length}`),
    h('li', {}, q ? `Quiz best: ${q.best} / ${q.total}` : 'Quiz: not taken yet'),
    h('li', {}, isLessonComplete(lesson.id) ? 'Lesson completed ✓' : 'Lesson not completed yet'),
  );
}
