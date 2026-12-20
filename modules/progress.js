// Recording learning progress in the versioned store. (The Progress page,
// skills map and streak display arrive in Milestone 5; the data is saved now.)

import { getState, update } from './storage.js';

/** Local calendar date as YYYY-MM-DD (not UTC), used for streaks. */
export function localDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function touchActivity(s) {
  const today = localDate();
  if (!s.activityDays.includes(today)) s.activityDays = [...s.activityDays, today].slice(-400);
}

export function recordVisit(lessonId) {
  update((s) => {
    s.recent = [lessonId, ...s.recent.filter((x) => x !== lessonId)].slice(0, 10);
    touchActivity(s); // reading a lesson is learning: it keeps the streak alive
  });
}

export function toggleBookmark(lessonId) {
  update((s) => {
    s.bookmarks = s.bookmarks.includes(lessonId) ? s.bookmarks.filter((x) => x !== lessonId) : [lessonId, ...s.bookmarks];
  });
}

export const isBookmarked = (id) => getState().bookmarks.includes(id);

export function setLessonComplete(lessonId, done) {
  update((s) => {
    if (done) {
      s.progress.lessons[lessonId] = { completedAt: new Date().toISOString() };
      touchActivity(s);
    } else delete s.progress.lessons[lessonId];
  });
}

export function recordExerciseSolved(exerciseId, lessonId) {
  update((s) => {
    if (!s.progress.exercises[exerciseId]) {
      s.progress.exercises[exerciseId] = { lessonId, solvedAt: new Date().toISOString() };
      touchActivity(s);
    }
  });
}

export function recordQuiz(lessonId, score, total) {
  update((s) => {
    const prev = s.progress.quizzes[lessonId];
    touchActivity(s);
    s.progress.quizzes[lessonId] = {
      last: score,
      best: Math.max(score, prev?.best ?? 0),
      total,
      attempts: (prev?.attempts ?? 0) + 1,
      at: new Date().toISOString(),
    };
  });
}

export function recordProjectComplete(projectId) {
  update((s) => {
    if (!s.progress.projects[projectId]) {
      s.progress.projects[projectId] = { completedAt: new Date().toISOString() };
      touchActivity(s);
    }
  });
}

export const isProjectComplete = (id) => Boolean(getState().progress.projects[id]);
export const isLessonComplete = (id) => Boolean(getState().progress.lessons[id]);
export const isExerciseSolved = (id) => Boolean(getState().progress.exercises[id]);
export const quizResult = (lessonId) => getState().progress.quizzes[lessonId] ?? null;
