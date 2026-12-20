// Projects: one per level. The built one links to its page with checkpoint
// progress; the others say, honestly, which milestone delivers them.

import { h } from '../dom.js';
import { pageHeader, section, comingLaterPanel, badge } from '../components.js';
import { PROJECTS } from '../../data/projects/index.js';
import { getLevel } from '../../data/levels.js';
import { isExerciseSolved, isProjectComplete } from '../progress.js';

export function render() {
  return {
    title: 'Projects',
    main: h(
      'div',
      { class: 'page' },
      pageHeader({ eyebrow: 'Build & practice', title: 'Projects', lead: 'One project per level. Each is split into checkpoints with automatic tests, so you always know whether your code does what it should.' }),
      PROJECTS.map((p) => {
        const level = getLevel(p.level);
        return section(
          { id: p.id, title: `${level.name}: ${p.title}` },
          h('p', {}, p.summary),
          p.loader ? builtCard(p) : comingLaterPanel({ milestone: p.milestone, summary: `This project is built in Milestone ${p.milestone}, once the lessons it depends on exist.` }),
        );
      }),
    ),
  };
}

function builtCard(p) {
  const holder = h('div', { class: 'project-card' }, h('p', { class: 'muted' }, 'Loading…'));
  p.loader().then((project) => {
    const solved = project.checkpoints.filter((c) => isExerciseSolved(c.id)).length;
    const done = isProjectComplete(p.id) || solved === project.checkpoints.length;
    holder.replaceChildren(
      h('div', { class: 'chip-row' }, badge(`${project.checkpoints.length} checkpoints`, { iconName: 'check' }), badge(`about ${project.minutes} minutes`, { iconName: 'clock' }), badge(done ? 'Completed' : `${solved} of ${project.checkpoints.length} done`, { tone: done ? 'success' : 'neutral' })),
      h('progress', { class: 'proj-progress', max: project.checkpoints.length, value: solved, attrs: { 'aria-label': `${solved} of ${project.checkpoints.length} checkpoints complete` } }),
      h('a', { class: 'btn btn-primary', href: `#/project/${p.id}` }, solved === 0 ? 'Start the project' : done ? 'Review the project' : 'Continue the project'),
    );
  });
  return holder;
}
