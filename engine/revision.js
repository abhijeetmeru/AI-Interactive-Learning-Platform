// Revision Mode scheduling: a Leitner box system for flashcards.
// Pure (dates are passed in as local "YYYY-MM-DD" strings), so tests can
// replay weeks of reviews without a clock.
//
// A card starts in box 1. "I knew it" moves it up one box, "Not yet" sends it
// back to box 1. Box n is due again after BOX_DAYS[n] days. Cards never seen
// are new; the session offers due cards first, then new ones.

/** Days until a card in each box is due again (box 1 = tomorrow). */
export const BOX_DAYS = Object.freeze({ 1: 1, 2: 2, 3: 4, 4: 8, 5: 16 });
export const MAX_BOX = 5;

/** Add whole days to a local date string. */
export function addDays(day, n) {
  const [y, m, d] = day.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

/** Today's local date as "YYYY-MM-DD". */
export function localDay(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * The record of a card after one review.
 * @param {{ box: number, due: string } | undefined} card
 * @param {boolean} knew
 * @param {string} today "YYYY-MM-DD"
 * @returns {{ box: number, due: string }}
 */
export function review(card, knew, today) {
  const box = knew ? Math.min((card?.box ?? 0) + 1, MAX_BOX) : 1;
  return { box, due: addDays(today, BOX_DAYS[box]) };
}

/** Is a stored record valid? (Imported data is untrusted.) */
export function isCardRecord(r) {
  return r !== null && typeof r === 'object' && Number.isInteger(r.box) && r.box >= 1 && r.box <= MAX_BOX && typeof r.due === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.due);
}

/**
 * Order the cards for a session: due (oldest due date first), then new, up to `limit`.
 * Cards that are not due yet are left out.
 * @param {string[]} ids card ids in deck order
 * @param {Record<string, {box: number, due: string}>} records
 * @param {string} today
 * @param {number} [limit]
 */
export function sessionQueue(ids, records, today, limit = 20) {
  const due = [];
  const fresh = [];
  for (const id of ids) {
    const r = records[id];
    if (!isCardRecord(r)) fresh.push(id);
    else if (r.due <= today) due.push(id);
  }
  due.sort((a, b) => (records[a].due < records[b].due ? -1 : records[a].due > records[b].due ? 1 : 0));
  return [...due, ...fresh].slice(0, limit);
}

/** Counts for a deck: new, due today, learning (box 1–2), known (box 3+), and by box. */
export function deckStats(ids, records, today) {
  const s = { total: ids.length, fresh: 0, due: 0, learning: 0, known: 0, boxes: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } };
  for (const id of ids) {
    const r = records[id];
    if (!isCardRecord(r)) {
      s.fresh += 1;
      continue;
    }
    s.boxes[r.box] += 1;
    if (r.due <= today) s.due += 1;
    if (r.box <= 2) s.learning += 1;
    else s.known += 1;
  }
  return s;
}
