// Pure maths for the Progress page: no DOM, no storage. Everything takes plain
// data (curriculum entries, ids of built and completed lessons, saved state)
// so it can be tested in Node against hand-computed results.

const DAY_MS = 86_400_000;

/** Days since 1970-01-01 for a "YYYY-MM-DD" string (calendar arithmetic only, so daylight-saving shifts can't matter). */
export function dayNumber(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return NaN;
  return Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY_MS);
}

/**
 * Learning streaks from the list of days with activity.
 * `current` counts consecutive days ending today — or yesterday, so the streak
 * isn't shown as lost before the learner has had a chance to study today.
 * @param {string[]} days "YYYY-MM-DD" strings, any order, duplicates allowed
 * @param {string} today "YYYY-MM-DD"
 * @returns {{ current: number, longest: number, activeDays: number, lastActive: string | null, studiedToday: boolean }}
 */
export function streaks(days, today) {
  const nums = [...new Set(days.map(dayNumber).filter(Number.isFinite))].sort((a, b) => a - b);
  if (nums.length === 0) return { current: 0, longest: 0, activeDays: 0, lastActive: null, studiedToday: false };
  let longest = 1;
  let run = 1;
  for (let i = 1; i < nums.length; i++) {
    run = nums[i] === nums[i - 1] + 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  const last = nums.at(-1);
  const t = dayNumber(today);
  let current = 0;
  if (Number.isFinite(t) && (last === t || last === t - 1)) {
    current = 1;
    for (let i = nums.length - 2; i >= 0 && nums[i] === nums[i + 1] - 1; i--) current += 1;
  }
  const lastActive = new Date(last * DAY_MS).toISOString().slice(0, 10);
  return { current, longest, activeDays: nums.length, lastActive, studiedToday: last === t };
}

/**
 * Completion counts overall and by level, module and track.
 * Unknown ids in `completeIds` (e.g. from an old export) are ignored.
 * @param {{ id: string, level: string, module: number, track: string }[]} entries
 * @param {Set<string>} builtIds @param {Set<string>} completeIds
 */
export function completionStats(entries, builtIds, completeIds) {
  const blank = () => ({ total: 0, built: 0, complete: 0 });
  const overall = blank();
  const byLevel = {};
  const byModule = {};
  const byTrack = {};
  for (const e of entries) {
    const built = builtIds.has(e.id);
    const done = built && completeIds.has(e.id);
    for (const bucket of [overall, (byLevel[e.level] ??= blank()), (byModule[e.module] ??= blank()), (byTrack[e.track] ??= blank())]) {
      bucket.total += 1;
      if (built) bucket.built += 1;
      if (done) bucket.complete += 1;
    }
  }
  return { overall, byLevel, byModule, byTrack };
}

/** Weights of a lesson's score: finishing it, solving its exercises, passing its quiz. */
export const SCORE_WEIGHTS = Object.freeze({ completed: 0.4, exercises: 0.3, quiz: 0.3 });

/**
 * 0–1 score for one lesson from the learner's saved progress.
 * @param {{ completed: boolean, exercisesSolved: number, exercisesTotal: number, quizBest: number | null, quizTotal: number | null }} p
 */
export function lessonScore(p) {
  const ex = p.exercisesTotal > 0 ? Math.min(1, p.exercisesSolved / p.exercisesTotal) : 0;
  const quiz = p.quizTotal > 0 && p.quizBest !== null ? Math.min(1, p.quizBest / p.quizTotal) : 0;
  return SCORE_WEIGHTS.completed * (p.completed ? 1 : 0) + SCORE_WEIGHTS.exercises * ex + SCORE_WEIGHTS.quiz * quiz;
}

/**
 * Per-track skill numbers.
 *  - `progress`: sum of lesson scores ÷ ALL topics in the track (unbuilt topics count as 0) — how far through the track you are.
 *  - `mastery`: average lesson score over the lessons that exist — how well you know what is available.
 * @param {{ id: string, track: string }[]} entries every curriculum entry
 * @param {Map<string, number>} scores lesson id → score for built lessons
 */
export function trackSkills(entries, scores) {
  const out = {};
  for (const e of entries) {
    const t = (out[e.track] ??= { total: 0, built: 0, sum: 0 });
    t.total += 1;
    if (scores.has(e.id)) {
      t.built += 1;
      t.sum += scores.get(e.id);
    }
  }
  return Object.fromEntries(
    Object.entries(out).map(([track, t]) => [track, { total: t.total, built: t.built, progress: t.total ? t.sum / t.total : 0, mastery: t.built ? t.sum / t.built : 0 }]),
  );
}

/** A plain-words label for a 0–1 value. */
export function skillLabel(v) {
  if (v <= 0) return 'Not started';
  if (v < 0.25) return 'Getting started';
  if (v < 0.5) return 'Developing';
  if (v < 0.8) return 'Solid';
  return 'Strong';
}

/**
 * What to do next: pick up the most recently visited unfinished lesson, and
 * suggest the first unfinished built lesson in course order.
 * @param {{ id: string }[]} entries in course order
 * @returns {{ continueId: string | null, nextId: string | null }}
 */
export function suggest(entries, builtIds, completeIds, recent) {
  const open = (id) => builtIds.has(id) && !completeIds.has(id);
  const continueId = recent.find(open) ?? null;
  const nextId = entries.find((e) => open(e.id) && e.id !== continueId)?.id ?? null;
  return { continueId, nextId };
}
