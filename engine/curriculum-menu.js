// Pure logic behind the sidebar's Curriculum menu: the level → module → lesson
// tree with completion counts, which level and module hold the current page,
// and which level opens by default. No DOM; the UI is modules/sidebar.js.

/**
 * @typedef {{ id: string, title: string, built: boolean, done: boolean }} MenuLesson
 * @typedef {{ number: number, label: string, title: string, lessons: MenuLesson[], done: number, total: number }} MenuModule
 * @typedef {{ id: string, name: string, icon: string, modules: MenuModule[], done: number, total: number }} MenuLevel
 */

/** Module numbers shown as two digits ("01" … "20"), like the screenshot's list. */
export const moduleLabel = (number) => String(number).padStart(2, '0');

/**
 * Build the menu tree.
 * @param {readonly any[]} levels LEVELS from data/levels.js
 * @param {(moduleNumber: number) => readonly { id: string, title: string }[]} topicsInModule
 * @param {(lessonId: string) => boolean} isBuilt
 * @param {Record<string, unknown>} completed progress.lessons from the store (id → record)
 * @returns {MenuLevel[]}
 */
export function buildCurriculumMenu(levels, topicsInModule, isBuilt, completed = {}) {
  return levels.map((level) => {
    const modules = level.modules.map((m) => {
      const lessons = topicsInModule(m.number).map((t) => ({
        id: t.id,
        title: t.title,
        built: isBuilt(t.id),
        done: Object.hasOwn(completed, t.id),
      }));
      return {
        number: m.number,
        label: moduleLabel(m.number),
        title: m.title,
        lessons,
        done: lessons.filter((l) => l.done).length,
        total: lessons.length,
      };
    });
    return {
      id: level.id,
      name: level.name,
      icon: level.icon,
      modules,
      done: modules.reduce((n, m) => n + m.done, 0),
      total: modules.reduce((n, m) => n + m.total, 0),
    };
  });
}

/**
 * Where a route sits in the menu, so the sidebar can open it.
 * @param {MenuLevel[]} menu
 * @param {{ name: string, params?: Record<string, string> }} route
 * @returns {{ levelId: string, moduleNumber: number | null } | null}
 */
export function locateInMenu(menu, route) {
  if (route.name === 'level') {
    return menu.some((l) => l.id === route.params?.id) ? { levelId: route.params.id, moduleNumber: null } : null;
  }
  if (route.name === 'lesson') {
    for (const level of menu) {
      for (const m of level.modules) {
        if (m.lessons.some((l) => l.id === route.params?.id)) return { levelId: level.id, moduleNumber: m.number };
      }
    }
  }
  return null;
}

/**
 * The level to open when the current page is not in the curriculum: the
 * first level with an unfinished lesson (Beginner for a new learner), or the
 * first level once everything is done.
 * @param {MenuLevel[]} menu
 */
export function defaultOpenLevel(menu) {
  return (menu.find((l) => l.done < l.total) ?? menu[0])?.id ?? null;
}

/** "3 of 7 lessons done": the pill's text for screen readers. */
export function progressLabel(done, total) {
  return `${done} of ${total} ${total === 1 ? 'lesson' : 'lessons'} done`;
}
