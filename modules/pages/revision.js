// Revision Mode: fast review in five tabs — flashcards of every glossary term
// (with spaced repetition), metric formulas with worked examples computed by
// the engine, architecture cheat sheets, a security checklist and interview
// questions. Flashcard boxes and checklist ticks are saved in this browser.

import { h, replaceChildren } from '../dom.js';
import { icon } from '../icons.js';
import { pageHeader, trackBadge, dataLabel } from '../components.js';
import { renderBlock, renderInline } from '../lesson/blocks.js';
import { referenceContext } from '../reference/terms.js';
import { getState, update, subscribe } from '../storage.js';
import { isLessonComplete } from '../progress.js';
import { GLOSSARY } from '../../data/glossary.js';
import { FORMULAS } from '../../data/revision/formulas.js';
import { CHEAT_SHEETS, SECURITY_CHECKLIST, INTERVIEW_QUESTIONS } from '../../data/revision/sheets.js';
import { review, sessionQueue, deckStats, localDay, BOX_DAYS, MAX_BOX } from '../../engine/revision.js';
import { getEntry } from '../../data/curriculum.js';
import { TRACKS } from '../../data/tracks.js';

export const REVISION_TABS = Object.freeze([
  { id: 'flashcards', label: 'Flashcards', desc: 'Every glossary term as a card. Cards you know come back less often; cards you miss come back tomorrow.' },
  { id: 'formulas', label: 'Formulas', desc: 'The metric and cost formulas from the course, each with a tiny example computed by the same code the lessons use.' },
  { id: 'cheat-sheets', label: 'Cheat sheets', desc: 'Architectures on one screen, with a link to the lesson behind each part.' },
  { id: 'security', label: 'Security checklist', desc: 'What to check before an AI feature ships. Ticks are saved in this browser.' },
  { id: 'interview', label: 'Interview questions', desc: 'Common AI engineering questions with short model answers. Answer out loud first, then reveal.' },
]);

const cardId = (entry) => `term:${entry.key}`;
const lessonTitle = (id) => getEntry(id)?.title ?? id;
const SESSION_SIZE = 20;

/** Glossary entries in course order: by the module that introduces them, then A–Z. */
const COURSE_ORDER = [...GLOSSARY].sort((a, b) => a.module - b.module || a.key.localeCompare(b.key, 'en'));

/** Deck choices: everything, one track, or terms from lessons you completed. New cards come in course order. */
export function deckEntries(deck, entries = COURSE_ORDER, completed = isLessonComplete) {
  if (deck === 'completed') return entries.filter((e) => e.lessons.some((id) => completed(id)));
  if (deck && deck !== 'all') return entries.filter((e) => e.track === deck);
  return entries;
}

function flashcardsTab() {
  const ctx = referenceContext();
  const deckSel = h('select', { class: 'pg-select', attrs: { 'aria-label': 'Deck' } }, [['all', 'All terms'], ['completed', 'Terms from lessons I completed'], ...TRACKS.map((t) => [t.id, `${t.name} track`])].map(([v, t]) => h('option', { value: v }, t)));
  const stats = h('p', { class: 'muted', attrs: { role: 'status', 'aria-live': 'polite' } });
  const stage = h('div', { class: 'fc-stage' });
  let queue = [];
  let pos = 0;
  let reviewed = 0;

  const byId = new Map(GLOSSARY.map((e) => [cardId(e), e]));
  const records = () => getState().revision.cards;

  function start() {
    const ids = deckEntries(deckSel.value).map(cardId);
    queue = sessionQueue(ids, records(), localDay(), SESSION_SIZE);
    pos = 0;
    reviewed = 0;
    showStats(ids);
    showCard();
  }
  function showStats(ids = deckEntries(deckSel.value).map(cardId)) {
    const s = deckStats(ids, records(), localDay());
    stats.textContent = `${s.total} cards in this deck: ${s.due} due today, ${s.fresh} new, ${s.learning} still learning, ${s.known} known well.`;
  }
  function showCard() {
    if (pos >= queue.length) {
      const ids = deckEntries(deckSel.value).map(cardId);
      const next = ids.map((id) => records()[id]?.due).filter(Boolean).sort()[0];
      replaceChildren(
        stage,
        h(
          'div',
          { class: 'empty-state fc-done' },
          h('p', {}, reviewed ? `Session done: ${reviewed} ${reviewed === 1 ? 'card' : 'cards'} reviewed.` : queue.length === 0 ? 'Nothing is due in this deck today.' : ''),
          next && h('p', { class: 'muted' }, `The next card in this deck is due on ${next}.`),
          h('button', { type: 'button', class: 'btn btn-secondary', onClick: start }, icon('refresh', { size: 16 }), 'Check again'),
        ),
      );
      return;
    }
    const entry = byId.get(queue[pos]);
    const rec = records()[queue[pos]];
    const answer = h(
      'div',
      { class: 'fc-answer', hidden: true },
      h('p', { class: 'fc-def' }, renderInline(entry.definitions[0].definition.replace(/\[\[|\]\]/g, ''), ctx)),
      h('p', { class: 'muted' }, 'From ', h('a', { href: `#/lesson/${entry.lessons[0]}` }, lessonTitle(entry.lessons[0]))),
    );
    const reveal = h('button', { type: 'button', class: 'btn btn-primary' }, 'Show the definition');
    const grade = h(
      'div',
      { class: 'fc-grade', hidden: true },
      h('button', { type: 'button', class: 'btn btn-secondary', onClick: () => mark(false) }, 'Not yet'),
      h('button', { type: 'button', class: 'btn btn-primary', onClick: () => mark(true) }, icon('check', { size: 16 }), 'I knew it'),
    );
    reveal.addEventListener('click', () => {
      answer.hidden = false;
      grade.hidden = false;
      reveal.hidden = true;
      grade.querySelector('.btn-primary').focus();
    });
    function mark(knew) {
      const id = queue[pos];
      const today = localDay();
      update((s) => {
        s.revision.cards[id] = review(s.revision.cards[id], knew, today);
      });
      reviewed += 1;
      pos += 1;
      showStats();
      showCard();
      stage.querySelector('.fc-term, .fc-done p')?.focus?.();
    }
    replaceChildren(
      stage,
      h(
        'article',
        { class: 'fc-card', dataset: { track: entry.track }, attrs: { 'aria-label': `Card ${pos + 1} of ${queue.length}` } },
        h('div', { class: 'fc-meta' }, h('span', { class: 'muted' }, `Card ${pos + 1} of ${queue.length} · ${rec ? `box ${rec.box} of ${MAX_BOX}` : 'new'}`), trackBadge(entry.track)),
        h('p', { class: 'fc-prompt muted' }, 'What does this term mean?'),
        h('h3', { class: 'fc-term', tabIndex: -1 }, entry.term),
        answer,
        reveal,
        grade,
      ),
    );
  }
  deckSel.addEventListener('change', start);
  start();
  return h(
    'div',
    {},
    h('div', { class: 'gl-tools' }, deckSel),
    stats,
    stage,
    h('p', { class: 'field-hint' }, `How it works: a card starts in box 1. "I knew it" moves it up a box (up to box ${MAX_BOX}), "Not yet" sends it back to box 1. A card comes back after ${Object.entries(BOX_DAYS).map(([b, d]) => `${d} ${d === 1 ? 'day' : 'days'} in box ${b}`).join(', ')}. Each session shows up to ${SESSION_SIZE} cards, due ones first.`),
  );
}

function formulasTab() {
  const ctx = referenceContext();
  return h(
    'ul',
    { class: 'rv-formulas' },
    FORMULAS.map((f) => {
      let result;
      try {
        result = f.format(f.compute());
      } catch (err) {
        result = `(could not compute: ${err.message})`;
      }
      return h(
        'li',
        { class: 'rv-formula', dataset: { track: f.track } },
        h('div', { class: 'gl-head' }, h('h3', { class: 'gl-term' }, f.name), trackBadge(f.track), f.label && dataLabel(f.label)),
        h('div', { class: 'math' }, h('code', { class: 'math-formula' }, f.formula)),
        h('p', {}, renderInline(f.explain, ctx)),
        h('p', { class: 'rv-example' }, h('strong', {}, 'Example: '), f.given, ' ', h('span', { class: 'worked-value' }, result)),
        h('p', { class: 'muted' }, 'Lesson: ', h('a', { href: `#/lesson/${f.lesson}` }, lessonTitle(f.lesson))),
      );
    }),
  );
}

function cheatSheetsTab() {
  const ctx = referenceContext();
  return h(
    'div',
    { class: 'rv-sheets' },
    CHEAT_SHEETS.map((s) =>
      h(
        'section',
        { class: 'rv-sheet', attrs: { 'aria-labelledby': `sheet-${s.id}` } },
        h('h3', { class: 'rv-sheet-title', id: `sheet-${s.id}` }, s.title),
        h('p', { class: 'muted' }, s.summary),
        s.blocks.map((b) => renderBlock(b, ctx)),
      ),
    ),
  );
}

function securityTab() {
  const ctx = referenceContext();
  const all = SECURITY_CHECKLIST.flatMap((g) => g.items.map((i) => i.id));
  const count = h('p', { class: 'muted', attrs: { role: 'status', 'aria-live': 'polite' } });
  const boxes = new Map();
  const sync = () => {
    const ticked = new Set(getState().revision.checklist);
    for (const [id, box] of boxes) box.checked = ticked.has(id);
    const n = all.filter((id) => ticked.has(id)).length;
    count.textContent = `${n} of ${all.length} checked.`;
  };
  const toggle = (id, on) =>
    update((s) => {
      const set = new Set(s.revision.checklist);
      if (on) set.add(id);
      else set.delete(id);
      s.revision.checklist = [...set];
    });
  const groups = SECURITY_CHECKLIST.map((g) =>
    h(
      'fieldset',
      { class: 'rv-check-group' },
      h('legend', {}, g.group),
      g.items.map((item) => {
        const box = h('input', { type: 'checkbox', id: `chk-${item.id}`, onChange: (e) => toggle(item.id, e.target.checked) });
        boxes.set(item.id, box);
        return h('div', { class: 'rv-check' }, box, h('label', { htmlFor: `chk-${item.id}` }, item.text), h('a', { class: 'rv-check-link', href: `#/lesson/${item.lesson}` }, lessonTitle(item.lesson)));
      }),
    ),
  );
  const clear = h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => update((s) => void (s.revision.checklist = [])) }, icon('trash', { size: 14 }), 'Clear all ticks');
  sync();
  const off = subscribe(sync);
  const el = h('div', {}, renderBlock({ type: 'callout', kind: 'note', title: 'Use it per feature', text: 'Go through the list for each AI feature before release. A tick means you checked it for that feature, not that the course taught it.' }, ctx), count, groups, clear);
  el.destroy = off;
  return el;
}

function interviewTab() {
  const ctx = referenceContext();
  let track = 'all';
  const list = h('ul', { class: 'rv-questions' });
  const options = [['all', 'All'], ...TRACKS.filter((t) => INTERVIEW_QUESTIONS.some((q) => q.track === t.id)).map((t) => [t.id, t.name])];
  const chips = options.map(([v, t]) => {
    const b = h('button', { type: 'button', class: 'chip', attrs: { 'aria-pressed': String(v === track) } }, t);
    b.addEventListener('click', () => {
      track = v;
      chips.forEach((c, i) => c.setAttribute('aria-pressed', String(options[i][0] === v)));
      draw();
    });
    return b;
  });
  function draw() {
    const qs = INTERVIEW_QUESTIONS.filter((q) => track === 'all' || q.track === track);
    replaceChildren(
      list,
      qs.map((q) =>
        h(
          'li',
          { class: 'rv-question', dataset: { track: q.track } },
          h('details', {}, h('summary', {}, q.q), h('p', {}, renderInline(q.a, ctx)), h('p', { class: 'muted' }, 'Go deeper: ', h('a', { href: `#/lesson/${q.lesson}` }, lessonTitle(q.lesson)))),
        ),
      ),
    );
  }
  draw();
  return h('div', {}, h('div', { class: 'chip-row', attrs: { role: 'group', 'aria-label': 'Filter by track' } }, chips), list);
}

const BUILDERS = { flashcards: flashcardsTab, formulas: formulasTab, 'cheat-sheets': cheatSheetsTab, security: securityTab, interview: interviewTab };

export function render(route) {
  let current = REVISION_TABS.some((t) => t.id === route.query.tab) ? route.query.tab : 'flashcards';
  const panel = h('div', { class: 'tab-panel', id: 'rv-panel', attrs: { role: 'tabpanel', tabindex: '0' } });
  const desc = h('p', { class: 'tab-desc' });
  let panelContent = null;
  const tabs = REVISION_TABS.map((t) =>
    h('button', { type: 'button', class: 'tab', id: `rv-tab-${t.id}`, attrs: { role: 'tab', 'aria-controls': 'rv-panel', 'aria-selected': String(t.id === current) }, onClick: () => select(t.id, true) }, t.label),
  );
  function select(id, fromClick) {
    current = id;
    tabs.forEach((b, i) => {
      b.setAttribute('aria-selected', String(REVISION_TABS[i].id === id));
      b.tabIndex = REVISION_TABS[i].id === id ? 0 : -1;
    });
    const tab = REVISION_TABS.find((t) => t.id === id);
    desc.textContent = tab.desc;
    panel.setAttribute('aria-labelledby', `rv-tab-${id}`);
    panelContent?.destroy?.();
    panelContent = BUILDERS[id]();
    replaceChildren(panel, panelContent);
    if (fromClick) history.replaceState(null, '', `#/revision?tab=${id}`);
  }
  const tablist = h('div', { class: 'tablist', attrs: { role: 'tablist', 'aria-label': 'Revision sections' } }, tabs);
  tablist.addEventListener('keydown', (e) => {
    const i = REVISION_TABS.findIndex((t) => t.id === current);
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (i + step + REVISION_TABS.length) % REVISION_TABS.length;
    select(REVISION_TABS[next].id, true);
    tabs[next].focus();
  });
  select(current, false);

  return {
    title: 'Revision Mode',
    main: h(
      'div',
      { class: 'page' },
      pageHeader({ eyebrow: 'Review', title: 'Revision Mode', lead: 'Fast review of the whole course: definitions, formulas, cheat sheets, a security checklist and interview questions. Flashcard progress and checklist ticks are saved in this browser and included in exports.' }),
      tablist,
      desc,
      panel,
    ),
    destroy: () => panelContent?.destroy?.(),
  };
}
