import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayNumber, streaks, completionStats, lessonScore, trackSkills, skillLabel, suggest, SCORE_WEIGHTS } from '../../engine/progress-stats.js';
import { buildExport, parseImport, summarizeState, EXPORT_FORMAT } from '../../engine/progress-io.js';
import { createDefaultState, CURRENT_VERSION } from '../../engine/store-core.js';
import { ALL_ENTRIES } from '../../data/curriculum.js';
import { LESSON_LOADERS } from '../../data/lessons/index.js';

test('dayNumber: consecutive calendar days differ by 1, across month, year and leap-day boundaries', () => {
  assert.equal(dayNumber('1970-01-01'), 0);
  assert.equal(dayNumber('2026-12-31') + 1, dayNumber('2027-01-01'));
  assert.equal(dayNumber('2028-02-28') + 2, dayNumber('2028-03-01')); // 2028 is a leap year
  assert.equal(dayNumber('2027-02-28') + 1, dayNumber('2027-03-01'));
  assert.ok(Number.isNaN(dayNumber('not a date')));
  assert.ok(Number.isNaN(dayNumber('2026-1-5')));
});

test('streaks: empty, single day, runs, gaps and duplicates', () => {
  assert.deepEqual(streaks([], '2026-12-20'), { current: 0, longest: 0, activeDays: 0, lastActive: null, studiedToday: false });
  assert.deepEqual(streaks(['2026-12-20'], '2026-12-20'), { current: 1, longest: 1, activeDays: 1, lastActive: '2026-12-20', studiedToday: true });
  const run = ['2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'];
  assert.equal(streaks(run, '2026-12-20').current, 4);
  assert.equal(streaks([...run].reverse(), '2026-12-20').current, 4); // order doesn't matter
  assert.equal(streaks([...run, ...run], '2026-12-20').activeDays, 4); // duplicates ignored
  const gap = ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-18', '2026-12-19', '2026-12-20'];
  const g = streaks(gap, '2026-12-20');
  assert.equal(g.current, 3);
  assert.equal(g.longest, 3);
  assert.equal(streaks(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-10'], '2026-12-10').longest, 4);
});

test('streaks: yesterday keeps the streak alive; two days ago ends it; month boundary works', () => {
  const days = ['2026-12-30', '2026-12-31', '2027-01-01'];
  assert.deepEqual(streaks(days, '2027-01-02'), { current: 3, longest: 3, activeDays: 3, lastActive: '2027-01-01', studiedToday: false });
  assert.equal(streaks(days, '2027-01-03').current, 0);
  assert.equal(streaks(days, '2027-01-03').longest, 3);
  assert.equal(streaks(['2026-12-21'], '2026-12-20').current, 0); // a "future" day (clock changed) doesn't count
});

test('streaks ignore malformed entries', () => {
  assert.equal(streaks(['bogus', '2026-12-20', '', '2026-12-19'], '2026-12-20').current, 2);
});

test('completionStats: counts by level, module and track from a small hand-made curriculum', () => {
  const entries = [
    { id: 'a', level: 'beginner', module: 1, track: 'llm' },
    { id: 'b', level: 'beginner', module: 1, track: 'rag' },
    { id: 'c', level: 'beginner', module: 2, track: 'llm' },
    { id: 'd', level: 'intermediate', module: 7, track: 'rag' },
  ];
  const s = completionStats(entries, new Set(['a', 'b', 'c']), new Set(['a', 'c', 'd', 'zzz']));
  assert.deepEqual(s.overall, { total: 4, built: 3, complete: 2 }); // d isn't built; zzz is unknown
  assert.deepEqual(s.byLevel.beginner, { total: 3, built: 3, complete: 2 });
  assert.deepEqual(s.byLevel.intermediate, { total: 1, built: 0, complete: 0 });
  assert.deepEqual(s.byModule[1], { total: 2, built: 2, complete: 1 });
  assert.deepEqual(s.byTrack.llm, { total: 2, built: 2, complete: 2 });
  assert.deepEqual(s.byTrack.rag, { total: 2, built: 1, complete: 0 });
});

test('lessonScore: weights add to 1 and match hand calculations', () => {
  assert.equal(SCORE_WEIGHTS.completed + SCORE_WEIGHTS.exercises + SCORE_WEIGHTS.quiz, 1);
  const none = { completed: false, exercisesSolved: 0, exercisesTotal: 6, quizBest: null, quizTotal: 4 };
  assert.equal(lessonScore(none), 0);
  assert.equal(lessonScore({ ...none, completed: true }), 0.4);
  assert.ok(Math.abs(lessonScore({ completed: true, exercisesSolved: 3, exercisesTotal: 6, quizBest: 2, quizTotal: 4 }) - (0.4 + 0.15 + 0.15)) < 1e-12);
  assert.equal(lessonScore({ completed: true, exercisesSolved: 6, exercisesTotal: 6, quizBest: 4, quizTotal: 4 }), 1);
  assert.equal(lessonScore({ completed: false, exercisesSolved: 9, exercisesTotal: 6, quizBest: 9, quizTotal: 4 }), 0.6); // capped, never above 1 per part
  assert.equal(lessonScore({ completed: false, exercisesSolved: 0, exercisesTotal: 0, quizBest: null, quizTotal: null }), 0); // no divide-by-zero
});

test('trackSkills: progress counts unbuilt topics as zero; mastery averages only built lessons', () => {
  const entries = [{ id: 'a', track: 'llm' }, { id: 'b', track: 'llm' }, { id: 'c', track: 'llm' }, { id: 'd', track: 'rag' }];
  const t = trackSkills(entries, new Map([['a', 1], ['b', 0.5]]));
  assert.deepEqual(t.llm, { total: 3, built: 2, progress: 0.5, mastery: 0.75 });
  assert.deepEqual(t.rag, { total: 1, built: 0, progress: 0, mastery: 0 });
});

test('skillLabel boundaries', () => {
  assert.deepEqual([0, 0.1, 0.25, 0.49, 0.5, 0.79, 0.8, 1].map(skillLabel), ['Not started', 'Getting started', 'Developing', 'Developing', 'Solid', 'Solid', 'Strong', 'Strong']);
});

test('suggest: continue the most recent unfinished lesson, next is the first other unfinished one in course order', () => {
  const entries = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  const built = new Set(['a', 'b', 'c']);
  assert.deepEqual(suggest(entries, built, new Set(['a']), ['c', 'a']), { continueId: 'c', nextId: 'b' });
  assert.deepEqual(suggest(entries, built, new Set(['a', 'b', 'c']), ['c']), { continueId: null, nextId: null });
  assert.deepEqual(suggest(entries, built, new Set(), []), { continueId: null, nextId: 'a' });
  assert.deepEqual(suggest(entries, built, new Set(['b']), ['d', 'b']), { continueId: null, nextId: 'a' }); // d isn't built
});

test('on the real curriculum: every built lesson has an entry, and stats add up', () => {
  const built = new Set(Object.keys(LESSON_LOADERS));
  for (const id of built) assert.ok(ALL_ENTRIES.some((e) => e.id === id), id);
  const s = completionStats(ALL_ENTRIES, built, new Set(['tokenization', 'embeddings']));
  assert.equal(s.overall.total, 121);
  assert.equal(s.overall.built, built.size);
  assert.equal(s.overall.complete, 2);
  assert.equal(Object.values(s.byTrack).reduce((n, t) => n + t.total, 0), 121);
  assert.equal(Object.values(s.byLevel).reduce((n, t) => n + t.total, 0), 121);
});

// ---------- export / import ----------

const sample = () => {
  const s = createDefaultState();
  s.progress.lessons.tokenization = { completedAt: '2026-12-01T10:00:00.000Z' };
  s.progress.exercises['tk-1'] = { lessonId: 'tokenization', solvedAt: '2026-12-01T10:05:00.000Z' };
  s.progress.quizzes.tokenization = { last: 3, best: 4, total: 4, attempts: 2, at: '2026-12-01T10:10:00.000Z' };
  s.progress.projects['prompt-workbench'] = { completedAt: '2026-12-02T10:00:00.000Z' };
  s.bookmarks = ['embeddings'];
  s.activityDays = ['2026-12-01', '2026-12-02', '2026-12-02'];
  s.playground['lesson:embeddings:x'] = 'console.log(1)';
  return s;
};

test('export → import round-trips the state exactly', () => {
  const state = sample();
  const text = JSON.stringify(buildExport(state, new Date('2026-12-20T09:00:00Z')));
  const r = parseImport(text);
  assert.equal(r.ok, true);
  assert.deepEqual(r.state, state);
  assert.deepEqual(r.summary, { lessons: 1, exercises: 1, quizzes: 1, projects: 1, bookmarks: 1, activeDays: 2, revisionCards: 0 });
  assert.equal(buildExport(state).format, EXPORT_FORMAT);
});

test('a raw saved state (not wrapped) is also accepted', () => {
  assert.equal(parseImport(JSON.stringify(sample())).ok, true);
});

test('import rejects empty, huge, non-JSON, wrong-shape and newer-version files with a reason', () => {
  assert.match(parseImport('').error, /empty/);
  assert.match(parseImport(undefined).error, /empty/);
  assert.match(parseImport('x'.repeat(5 * 1024 * 1024 + 1)).error, /too large/);
  assert.match(parseImport('not json').error, /not valid JSON/);
  assert.match(parseImport('[1,2,3]').error, /progress export/);
  assert.match(parseImport('{"hello":"world"}').error, /progress export/);
  assert.match(parseImport(JSON.stringify({ version: CURRENT_VERSION + 1, progress: {} })).error, /newer version/);
});

test('import sanitises untrusted content', () => {
  const evil = { version: CURRENT_VERSION, settings: { theme: 'neon' }, progress: { lessons: 5, exercises: [], quizzes: null }, bookmarks: ['ok', 7, { x: 1 }], recent: 'nope', activityDays: ['2026-12-01', 3], playground: { good: 'code', bad: { x: 1 }, worse: 42 } };
  const r = parseImport(JSON.stringify(evil));
  assert.equal(r.ok, true);
  assert.equal(r.state.settings.theme, 'system');
  assert.deepEqual(r.state.progress, { lessons: {}, quizzes: {}, exercises: {}, projects: {} });
  assert.deepEqual(r.state.bookmarks, ['ok']);
  assert.deepEqual(r.state.recent, []);
  assert.deepEqual(r.state.activityDays, ['2026-12-01']);
  assert.deepEqual(r.state.playground, { good: 'code' });
});

test('an older (version 0) save is migrated on import', () => {
  const r = parseImport(JSON.stringify({ progress: { lessons: { a: {} } }, bookmarks: ['x'] }));
  assert.equal(r.ok, true);
  assert.equal(r.migrated, true);
  assert.equal(r.state.version, CURRENT_VERSION);
  assert.equal(summarizeState(r.state).lessons, 1);
});
