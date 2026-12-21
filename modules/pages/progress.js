// Progress: completion by level, module and track, a skills map, the learning
// streak, and export / import / reset of everything saved in this browser.
// All numbers come from engine/progress-stats.js (tested); this file only draws.

import { h, replaceChildren } from '../dom.js';
import { pageHeader, section, badge } from '../components.js';
import { getState, replaceState } from '../storage.js';
import { isLessonComplete, isExerciseSolved, quizResult, localDate } from '../progress.js';
import { ALL_ENTRIES } from '../../data/curriculum.js';
import { LEVELS } from '../../data/levels.js';
import { TRACKS } from '../../data/tracks.js';
import { LESSON_LOADERS, loadLesson } from '../../data/lessons/index.js';
import { completionStats, lessonScore, trackSkills, skillLabel, streaks, suggest } from '../../engine/progress-stats.js';
import { buildExport, parseImport, summarizeState, MAX_IMPORT_BYTES } from '../../engine/progress-io.js';
import { createDefaultState } from '../../engine/store-core.js';

const pct = (v) => `${Math.round(v * 100)}%`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function bar(label, value, max, track) {
  return h('progress', { class: 'bar', value, max: Math.max(max, 1), dataset: track ? { track } : {}, attrs: { 'aria-label': label } });
}

/** One row of "name — bar — numbers". */
function barRow({ name, track, complete, total, built }) {
  const text = `${complete} of ${total} complete`;
  return h(
    'li',
    { class: 'bar-row', dataset: track ? { track } : {} },
    h('span', { class: 'bar-name' }, track && h('span', { class: 'track-dot', attrs: { 'aria-hidden': 'true' } }), name),
    bar(`${name}: ${text}`, complete, total, track),
    h('span', { class: 'bar-num' }, text, built < total && h('span', { class: 'muted' }, ` · ${built} built so far`)),
  );
}

export function render() {
  const body = h('div', { class: 'progress-body' }, h('p', { class: 'muted' }, 'Loading your progress…'));
  const dataTools = h('div', { class: 'data-tools' });
  let destroyed = false;

  async function draw() {
    const ids = Object.keys(LESSON_LOADERS);
    const lessons = await Promise.all(ids.map((id) => loadLesson(id)));
    if (destroyed) return;
    const built = new Set(ids);
    const complete = new Set(ids.filter(isLessonComplete));
    const state = getState();

    const scores = new Map(
      lessons.map((l) => {
        const q = quizResult(l.id);
        return [
          l.id,
          lessonScore({
            completed: complete.has(l.id),
            exercisesSolved: l.exercises.filter((e) => isExerciseSolved(e.id)).length,
            exercisesTotal: l.exercises.length,
            quizBest: q ? q.best : null,
            quizTotal: q ? q.total : l.quiz.length,
          }),
        ];
      }),
    );

    const stats = completionStats(ALL_ENTRIES, built, complete);
    const skills = trackSkills(ALL_ENTRIES, scores);
    const streak = streaks(state.activityDays, localDate());
    const exercisesSolved = lessons.reduce((n, l) => n + l.exercises.filter((e) => isExerciseSolved(e.id)).length, 0);
    const exercisesTotal = lessons.reduce((n, l) => n + l.exercises.length, 0);
    const quizzesTaken = lessons.filter((l) => quizResult(l.id)).length;
    const { continueId, nextId } = suggest(ALL_ENTRIES, built, complete, state.recent);
    const nameOf = (id) => ALL_ENTRIES.find((e) => e.id === id)?.title ?? id;

    replaceChildren(
      body,
      h(
        'dl',
        { class: 'stat-row' },
        [
          [`${stats.overall.complete} / ${stats.overall.total}`, 'topics completed'],
          [`${exercisesSolved} / ${exercisesTotal}`, 'exercises solved'],
          [`${quizzesTaken} / ${lessons.length}`, 'quizzes taken'],
          [`${streak.current}`, 'day streak'],
          [`${streak.longest}`, 'longest streak'],
        ].map(([n, label]) => h('div', { class: 'stat' }, h('dt', {}, label), h('dd', {}, n))),
      ),
      h(
        'p',
        { class: 'muted' },
        `${stats.overall.built} of ${stats.overall.total} topics have a lesson so far; the rest arrive in later milestones and are counted in the totals so the bars stay honest.`,
        streak.activeDays === 0 ? ' Open a lesson to start your streak.' : ` You have studied on ${plural(streak.activeDays, 'day')}${streak.studiedToday ? ', including today' : ''}. A streak continues if you studied yesterday.`,
      ),
      (continueId || nextId) &&
        section(
          { id: 'next', title: 'Where to go next' },
          h(
            'ul',
            { class: 'next-list' },
            continueId && h('li', {}, 'Pick up where you left off: ', h('a', { href: `#/lesson/${continueId}` }, nameOf(continueId))),
            nextId && h('li', {}, 'Next unfinished lesson: ', h('a', { href: `#/lesson/${nextId}` }, nameOf(nextId))),
          ),
        ),
      section(
        { id: 'levels', title: 'By level' },
        h('ul', { class: 'bar-list' }, LEVELS.map((l) => barRow({ name: l.name, ...stats.byLevel[l.id] }))),
      ),
      section(
        { id: 'modules', title: 'By module' },
        h(
          'ul',
          { class: 'bar-list' },
          LEVELS.flatMap((l) => l.modules.map((m) => barRow({ name: `${m.number}. ${m.title}`, ...stats.byModule[m.number] }))),
        ),
      ),
      section(
        { id: 'tracks', title: 'By track' },
        h('ul', { class: 'bar-list' }, TRACKS.map((t) => barRow({ name: t.name, track: t.id, ...stats.byTrack[t.id] }))),
      ),
      section(
        {
          id: 'skills',
          title: 'Skills map',
          intro:
            'How far you are through each track, and how well you know the lessons that exist so far. A lesson scores 40% for completing it, 30% for solving its exercises and 30% for your best quiz result. This is a study aid, not a certificate.',
        },
        h(
          'ul',
          { class: 'bar-list skills-list' },
          TRACKS.map((t) => {
            const s = skills[t.id];
            return h(
              'li',
              { class: 'bar-row', dataset: { track: t.id } },
              h('span', { class: 'bar-name' }, h('span', { class: 'track-dot', attrs: { 'aria-hidden': 'true' } }), t.name),
              bar(`${t.name}: ${pct(s.progress)} of the whole track`, s.progress, 1, t.id),
              h('span', { class: 'bar-num' }, `${pct(s.progress)} of the track`, h('span', { class: 'muted' }, s.built === 0 ? ' · no lessons built yet' : ` · ${skillLabel(s.mastery)} across the ${plural(s.built, 'available lesson')}`)),
            );
          }),
        ),
      ),
    );
  }

  // ---- export / import / reset ------------------------------------------
  const status = h('p', { class: 'data-status', attrs: { role: 'status', 'aria-live': 'polite' } });
  const confirmHost = h('div', { class: 'data-confirm' });
  const say = (msg, isError = false) => {
    status.textContent = msg;
    status.classList.toggle('field-error', isError);
  };
  const keepSettings = (next) => ({ ...next, settings: getState().settings });

  function download() {
    const text = JSON.stringify(buildExport(getState()), null, 2);
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = h('a', { href: url, download: `ai-learn-progress-${localDate()}.json` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    say('Exported. Keep the file somewhere safe; import it to restore this progress on any browser.');
  }

  function showConfirm({ title, lines, confirmLabel, danger, onConfirm }) {
    const cancel = h('button', { type: 'button', class: 'btn btn-secondary', onClick: () => replaceChildren(confirmHost) }, 'Cancel');
    const ok = h('button', { type: 'button', class: ['btn', danger ? 'btn-danger' : 'btn-primary'], onClick: () => { replaceChildren(confirmHost); onConfirm(); } }, confirmLabel);
    replaceChildren(confirmHost, h('div', { class: 'confirm-box', attrs: { role: 'alertdialog', 'aria-label': title } }, h('p', { class: 'confirm-title' }, title), h('ul', {}, lines.map((l) => h('li', {}, l))), h('div', { class: 'btn-row' }, ok, cancel)));
    cancel.focus();
  }

  const describe = (s) => `${plural(s.lessons, 'completed lesson')}, ${plural(s.exercises, 'solved exercise')}, ${plural(s.quizzes, 'quiz result')}, ${plural(s.projects, 'finished project')}, ${plural(s.bookmarks, 'bookmark')}, ${plural(s.activeDays, 'study day')}, ${plural(s.revisionCards ?? 0, 'revision card')} reviewed`;

  const fileInput = h('input', {
    type: 'file',
    accept: 'application/json,.json',
    class: 'visually-hidden',
    attrs: { 'aria-label': 'Choose a progress export file to import' },
    onChange: async () => {
      const file = fileInput.files?.[0];
      fileInput.value = '';
      if (!file) return;
      if (file.size > MAX_IMPORT_BYTES) return say('That file is too large to be a progress export (over 5 MB).', true);
      const result = parseImport(await file.text());
      if (!result.ok) return say(result.error, true);
      say('');
      showConfirm({
        title: 'Replace your progress with this file?',
        lines: [`The file contains: ${describe(result.summary)}.`, `You currently have: ${describe(summarizeState(getState()))}.`, 'Importing replaces your current progress and saved code. It does not change your theme. Export first if you want to keep what you have.'],
        confirmLabel: 'Replace my progress',
        onConfirm: () => {
          replaceState(keepSettings(result.state));
          say('Imported. Your progress has been replaced.');
          draw();
        },
      });
    },
  });

  dataTools.append(
    ...[
      h('p', { class: 'muted' }, 'Everything is saved only in this browser (LocalStorage). Export a backup before clearing browser data or switching devices. Exports include your progress, bookmarks and the code you saved in playgrounds. They never include any API key, because the app never stores one.'),
      h('div', { class: 'btn-row' },
        h('button', { type: 'button', class: 'btn btn-primary', onClick: download }, 'Export progress'),
        h('button', { type: 'button', class: 'btn btn-secondary', onClick: () => fileInput.click() }, 'Import progress…'),
        h('button', { type: 'button', class: 'btn btn-secondary', onClick: () => showConfirm({
          title: 'Delete all your progress?',
          lines: [`This permanently deletes: ${describe(summarizeState(getState()))}.`, 'It cannot be undone. Export first if you might want it back. Your theme is kept.'],
          confirmLabel: 'Yes, delete everything',
          danger: true,
          onConfirm: () => { replaceState(keepSettings(createDefaultState())); say('All progress has been deleted.'); draw(); },
        }) }, 'Reset progress…'),
        fileInput,
      ),
      confirmHost,
      status,
    ],
  );

  draw();

  return {
    title: 'Progress',
    main: h(
      'div',
      { class: 'page' },
      pageHeader({ eyebrow: 'Your learning', title: 'Progress', lead: 'Where you are in the course: completion by level, module and track, your skills, and your study streak.', badges: [badge('Saved in this browser only', { iconName: 'check' })] }),
      body,
      section({ id: 'data', title: 'Back up, restore or reset' }, dataTools),
    ),
    toc: [
      { id: 'levels', title: 'By level' },
      { id: 'modules', title: 'By module' },
      { id: 'tracks', title: 'By track' },
      { id: 'skills', title: 'Skills map' },
      { id: 'data', title: 'Back up, restore or reset' },
    ],
    destroy: () => { destroyed = true; },
  };
}
