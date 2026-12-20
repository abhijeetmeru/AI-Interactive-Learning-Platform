// One lazily created sandbox shared by all code exercises on a page.
// (Lesson pages build the same thing inline; Practice and Projects reuse this.)

import { createSandbox } from '../playground/sandbox.js';

export function createExerciseHost() {
  let sandbox = null;
  let handler = null;
  return {
    runCode(code, onEvent) {
      sandbox ??= createSandbox({ onEvent: (e) => handler?.(e) });
      handler = onEvent;
      return sandbox.run(code);
    },
    destroy() {
      sandbox?.destroy();
      sandbox = null;
    },
  };
}

/** Context that renderExercise/renderQuiz expect, for a lesson (or a project id). */
export function exerciseContext({ id, terms = new Map(), host, onSolved = () => {}, onQuiz = () => {} }) {
  return { lessonId: id, terms, runCode: host.runCode, onSolved, onQuiz };
}
