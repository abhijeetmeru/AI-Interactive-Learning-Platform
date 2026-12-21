// One project: goal, rules, lessons it uses, checkpoints (the same exercise
// component as lessons, so hints, solutions and sandboxed checks work the
// same), and the assembled project to explore at the end.

import { h, replaceChildren } from '../dom.js';
import { pageHeader, section, badge, asideBlock, tableOfContents } from '../components.js';
import { renderExercise } from '../lesson/exercises.js';
import { mountPlayground } from '../playground-widget.js';
import { createExerciseHost, exerciseContext } from '../exercise-host.js';
import { getProject } from '../../data/projects/index.js';
import { getEntry } from '../../data/curriculum.js';
import { isBuilt } from '../../data/lessons/index.js';
import { getLevel } from '../../data/levels.js';
import { isExerciseSolved, recordProjectComplete } from '../progress.js';
import { render as renderNotFound } from './not-found.js';

const COUNT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const countWord = (n) => COUNT_WORDS[n] ?? String(n);

export function render(route) {
  const meta = getProject(route.params.id);
  if (!meta) return renderNotFound(route);
  if (!meta.loader) {
    return {
      title: meta.title,
      main: h('div', { class: 'page' }, pageHeader({ eyebrow: 'Project', title: meta.title, lead: meta.summary }), h('p', {}, `This project is built in Milestone ${meta.milestone}.`), h('p', {}, h('a', { class: 'btn btn-secondary', href: '#/projects' }, 'Back to projects'))),
    };
  }

  const host = createExerciseHost();
  const disposers = [() => host.destroy()];
  const main = h('div', { class: 'page', dataset: { track: meta.track ?? 'llm' } }, h('p', { class: 'muted' }, 'Loading project…'));
  const aside = [h('div', {})];
  const view = { title: meta.title, main, aside, destroy: () => disposers.forEach((d) => d()) };

  meta.loader().then((project) => {
    const status = h('div', { class: 'project-status', attrs: { 'aria-live': 'polite' } });
    const bar = h('progress', { class: 'proj-progress', max: project.checkpoints.length, attrs: { 'aria-label': 'Checkpoints complete' } });
    const sync = () => {
      const solved = project.checkpoints.filter((c) => isExerciseSolved(c.id)).length;
      bar.value = solved;
      const done = solved === project.checkpoints.length;
      if (done) recordProjectComplete(project.id);
      replaceChildren(status, h('p', { class: done ? 'fb-correct' : 'muted' }, done ? `✓ All checkpoints pass — your ${project.title} is complete. Try the assembled version below.` : `${solved} of ${project.checkpoints.length} checkpoints complete.`), bar);
    };
    const ctx = exerciseContext({ id: `project:${project.id}`, host, onSolved: sync });
    const level = getLevel(project.level);

    replaceChildren(
      main,
      pageHeader({ eyebrow: `${level.name} project`, title: project.title, lead: project.summary, badges: [badge(`${project.checkpoints.length} checkpoints`, { iconName: 'check' }), badge(`about ${project.minutes} minutes`, { iconName: 'clock' })] }),
      section({ id: 'goal', title: 'Goal and rules' }, h('p', {}, project.goal), h('ul', {}, project.rules.map((r) => h('li', {}, r)))),
      section(
        { id: 'lessons', title: 'Lessons this project uses' },
        h('ul', { class: 'aside-links' }, project.lessons.map((id) => h('li', {}, isBuilt(id) ? h('a', { href: `#/lesson/${id}` }, getEntry(id).title) : h('span', {}, getEntry(id).title)))),
      ),
      section({ id: 'progress', title: 'Your progress' }, status),
      section({ id: 'checkpoints', title: 'Checkpoints', intro: 'Do them in order — each uses ideas from the one before. Press Run checks to test your code against the checkpoint\u2019s tests.' }, h('div', { class: 'exercises' }, project.checkpoints.map((c) => renderExercise(c, ctx)))),
      section({ id: 'assembled', title: project.assembled.title, intro: `All ${countWord(project.checkpoints.length)} pieces working together. Edit it, run it, and try your own requests.` }, h('div', { class: 'pg-host' })),
    );
    sync();
    mountPlayground(main.querySelector('.pg-host'), { examples: [project.assembled], scope: `project:${project.id}` })
      .then((w) => disposers.push(() => w.destroy()))
      .catch((err) => replaceChildren(main.querySelector('.pg-host'), h('p', { class: 'field-error' }, `Playground failed: ${err.message}`)));

    replaceChildren(aside[0], tableOfContents([{ id: 'goal', title: 'Goal and rules' }, { id: 'lessons', title: 'Lessons used' }, { id: 'progress', title: 'Your progress' }, { id: 'checkpoints', title: 'Checkpoints' }, { id: 'assembled', title: 'Assembled project' }]), asideBlock('More', h('p', { class: 'aside-text' }, h('a', { href: '#/projects' }, 'All projects'))));
  }).catch((err) => {
    console.error(err);
    replaceChildren(main, h('p', { class: 'field-error' }, `The project failed to load: ${err.message}`));
  });
  return view;
}
