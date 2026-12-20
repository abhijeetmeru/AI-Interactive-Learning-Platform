// Dashboard: what the course is, how every lesson works, levels, tracks,
// how simulated data is labelled, and what is available right now.

import { h } from '../dom.js';
import { icon } from '../icons.js';
import {
  pageHeader,
  section,
  linkCard,
  dataLabel,
  DATA_LABELS,
  vizLegend,
  tableOfContents,
  asideBlock,
} from '../components.js';
import { LEVELS, countTopics } from '../../data/levels.js';
import { TRACKS } from '../../data/tracks.js';
import { CURRENT_MILESTONE, MILESTONES } from '../../data/build-status.js';
import { ALL_ENTRIES } from '../../data/curriculum.js';
import { LESSON_LOADERS } from '../../data/lessons/index.js';
import { getState } from '../storage.js';
import { isLessonComplete, localDate } from '../progress.js';
import { suggest, streaks } from '../../engine/progress-stats.js';

/** "Continue learning" panel; null until the learner has opened a lesson. */
function continuePanel() {
  const state = getState();
  if (state.recent.length === 0 && state.activityDays.length === 0) return null;
  const built = new Set(Object.keys(LESSON_LOADERS));
  const complete = new Set([...built].filter(isLessonComplete));
  const { continueId, nextId } = suggest(ALL_ENTRIES, built, complete, state.recent);
  const targetId = continueId ?? nextId;
  const title = (id) => ALL_ENTRIES.find((e) => e.id === id)?.title ?? id;
  const streak = streaks(state.activityDays, localDate());
  return h(
    'div',
    { class: 'continue-panel' },
    h(
      'div',
      { class: 'continue-text' },
      h('p', { class: 'muted' }, targetId ? (continueId ? 'Continue where you left off' : 'Your next lesson') : 'You have finished every lesson built so far'),
      targetId && h('p', { class: 'continue-title' }, title(targetId)),
      h('p', { class: 'muted' }, `${complete.size} of ${built.size} built lessons completed${streak.current > 0 ? ` · ${streak.current}-day streak` : ''}`),
    ),
    targetId && h('a', { class: 'btn btn-primary', href: `#/lesson/${targetId}` }, continueId ? 'Continue' : 'Start', icon('arrow', { size: 16 })),
    h('a', { class: 'btn btn-secondary', href: '#/progress' }, 'See your progress'),
  );
}

const PHILOSOPHY = [
  { title: 'Easy example', body: 'Every idea starts from an everyday situation you already understand.' },
  { title: 'Visualize', body: 'Step through an interactive simulation of what happens inside.' },
  { title: 'Understand', body: 'Then the real mechanism, with a tiny worked example you can check by hand.' },
  { title: 'Build', body: 'Write it yourself in a sandboxed playground, against real algorithms or a Mock LLM.' },
  { title: 'Evaluate', body: 'Measure whether it works, and see how it fails.' },
  { title: 'Master', body: 'Practice, quizzes and projects lock it in.' },
];

const SECTIONS = [
  { id: 'how-lessons-work', title: 'How every lesson works' },
  { id: 'levels', title: 'Three levels' },
  { id: 'tracks', title: 'Six tracks' },
  { id: 'honest-data', title: 'What is real and what is simulated' },
  { id: 'build-status', title: 'What is available now' },
];

export function render() {
  const moduleCount = LEVELS.reduce((n, l) => n + l.modules.length, 0);

  const stats = h(
    'dl',
    { class: 'stat-row' },
    [
      [countTopics(), 'topics'],
      [moduleCount, 'modules'],
      [TRACKS.length, 'tracks'],
      [LEVELS.length, 'levels'],
    ].map(([n, label]) => h('div', { class: 'stat' }, h('dt', {}, label), h('dd', {}, String(n)))),
  );

  const main = h(
    'div',
    { class: 'page page-dashboard' },
    h(
      'div',
      { class: 'hero' },
      pageHeader({
        eyebrow: 'AI engineering, from zero to production',
        title: 'Understand how AI systems really work',
        lead:
          'Learn how large language models, retrieval-augmented generation (RAG) and AI agents work inside — then build, evaluate, secure and run them. No machine-learning background needed: every term and every bit of maths is explained when it first appears.',
      }),
      stats,
      continuePanel(),
      h(
        'div',
        { class: 'hero-actions' },
        h('a', { class: 'btn btn-primary', href: '#/roadmap' }, 'See the learning roadmap', icon('arrow', { size: 16 })),
        h('a', { class: 'btn btn-secondary', href: '#/lesson/embeddings' }, 'Try a full lesson: Embeddings'),
      ),
    ),

    section(
      { id: 'how-lessons-work', title: 'How every lesson works' },
      h(
        'ol',
        { class: 'philosophy' },
        PHILOSOPHY.map((step, i) =>
          h(
            'li',
            { class: 'philosophy-step' },
            h('span', { class: 'philosophy-num', attrs: { 'aria-hidden': 'true' } }, String(i + 1)),
            h('h3', { class: 'philosophy-title' }, step.title),
            h('p', { class: 'philosophy-body' }, step.body),
          ),
        ),
      ),
    ),

    section(
      { id: 'levels', title: 'Three levels', intro: 'Take them in order. Each level ends with a project.' },
      h(
        'div',
        { class: 'card-grid card-grid-3' },
        LEVELS.map((l) => {
          const first = l.modules[0].firstTopic;
          const last = l.modules.at(-1).lastTopic;
          return linkCard({
            href: `#/level/${l.id}`,
            title: l.name,
            iconName: 'bars',
            body: l.tagline,
            meta: `Modules ${l.modules[0].number}–${l.modules.at(-1).number} · Topics ${first}–${last}`,
          });
        }),
      ),
    ),

    section(
      { id: 'tracks', title: 'Six tracks', intro: 'Every lesson belongs to one track. Follow a track to study one subject across all levels.' },
      h(
        'div',
        { class: 'card-grid card-grid-3' },
        TRACKS.map((t) =>
          linkCard({ href: `#/track/${t.id}`, title: t.name, iconName: t.icon, body: t.description, track: t.id }),
        ),
      ),
    ),

    section(
      {
        id: 'honest-data',
        title: 'What is real and what is simulated',
        intro:
          'Everything works offline and gives the same result every time. Wherever a result does not come from a live, real model, it carries one of these labels:',
      },
      h(
        'ul',
        { class: 'label-list' },
        Object.entries(DATA_LABELS).map(([kind, d]) => h('li', {}, dataLabel(kind), h('span', {}, d.description))),
      ),
      h('h3', { class: 'subsection-title' }, 'Colours in visualizations'),
      h(
        'p',
        { class: 'muted' },
        'Colours mean the same thing in every visualization, and each also has a symbol so meaning never depends on colour alone.',
      ),
      vizLegend(),
    ),

    section(
      { id: 'build-status', title: 'What is available now' },
      h(
        'ol',
        { class: 'milestone-list' },
        MILESTONES.map((m) => {
          const done = m.number <= CURRENT_MILESTONE;
          return h(
            'li',
            { class: ['milestone', done && 'milestone-done'] },
            h('span', { class: 'milestone-mark' }, done ? icon('check', { size: 16, label: 'Done' }) : h('span', { class: 'visually-hidden' }, 'Not yet built')),
            h('span', {}, h('strong', {}, `Milestone ${m.number}: `), m.title),
          );
        }),
      ),
    ),
  );

  const current = MILESTONES.find((m) => m.number === CURRENT_MILESTONE + 1);
  return {
    title: 'Dashboard',
    main,
    toc: SECTIONS,
    aside: [
      tableOfContents(SECTIONS),
      current && asideBlock('Coming next', h('p', { class: 'aside-text' }, `Milestone ${current.number}: ${current.title}.`)),
    ],
  };
}
