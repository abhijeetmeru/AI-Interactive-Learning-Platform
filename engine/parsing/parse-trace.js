// Trace for the document-parsing visualization: one page of positioned text
// read three ways. State shape (drawn by visualizations/better-retrieval.js):
//
//   state = { caption, width, height, boxes: [{ id, x, y, w, h, text, order: number|null, status?: 'blocked'|'selected' }], text }

import { makeStep } from '../trace.js';
import { fileOrderText, rowOrderText, groupRows, findRepeatedNoise, findTables, parseLayout, parsingReport, bodySize } from './layout.js';

/**
 * @param {import('./layout.js').Page[]} pages
 * @param {{ sentences: readonly string[], tableRows: readonly (readonly string[])[], noise: readonly string[] }} truth
 * @param {number} [pageNumber]
 */
export function traceParsing(pages, truth, pageNumber = 1) {
  const page = pages.find((p) => p.number === pageNumber) ?? pages[0];
  const base = (order, status = {}) => page.boxes.map((b) => ({ id: b.id, x: b.x, y: b.y, w: b.w, h: b.h, text: b.text, order: order.get(b.id) ?? null, status: status[b.id] }));
  const caption = `Page ${page.number} of ${pages.length} · ${page.boxes.length} pieces of text with positions`;
  const report = (t) => parsingReport(t, truth);
  const summary = (r) => ({ 'sentences intact': `${r.sentencesIntact} of ${r.sentencesTotal}`, 'table rows intact': `${r.rowsIntact} of ${r.rowsTotal}`, 'header/footer lines left': r.noiseLeft });

  const fileOrder = new Map(page.boxes.map((b, i) => [b.id, i + 1]));
  const fileText = fileOrderText([page]);
  const rowIds = groupRows(page.boxes).flatMap((r) => r.boxes.map((b) => b.id));
  const rowOrder = new Map(rowIds.map((id, i) => [id, i + 1]));
  const rowText = rowOrderText([page]);
  const noise = findRepeatedNoise(pages);
  const noiseStatus = Object.fromEntries(page.boxes.filter((b) => noise.has(b.id)).map((b) => [b.id, 'blocked']));
  const kept = page.boxes.filter((b) => !noise.has(b.id));
  const body = bodySize(kept);
  const tables = findTables(kept.filter((b) => b.size === body));
  const tableStatus = Object.fromEntries(tables.flatMap((t) => t.ids).map((id) => [id, 'selected']));
  const result = parseLayout(pages);
  const pageIds = new Set(page.boxes.map((b) => b.id));
  const layoutOrder = new Map(result.order.filter((id) => pageIds.has(id)).map((id, i) => [id, i + 1]));
  const pageText = parseLayout([page]).text;

  const steps = [
    makeStep({
      state: { caption, width: page.width, height: page.height, boxes: base(fileOrder), text: fileText },
      operation: 'read in the order the file stores the text',
      codeLine: 1,
      highlights: [],
      metrics: summary(report(fileOrderText(pages))),
      explanation: 'A PDF stores where each piece of text is drawn, not the order to read it. This file wrote the right column first and the table one column at a time, so prices end up far from their services.',
    }),
    makeStep({
      state: { caption, width: page.width, height: page.height, boxes: base(rowOrder), text: rowText },
      operation: 'read top to bottom, left to right',
      codeLine: 2,
      highlights: [],
      metrics: summary(report(rowOrderText(pages))),
      explanation: 'Sorting by position fixes the table rows, but now each line of the left column is glued to the matching line of the right column, so sentences from two paragraphs are interleaved.',
    }),
    makeStep({
      state: { caption, width: page.width, height: page.height, boxes: base(rowOrder, noiseStatus), text: rowText },
      operation: 'drop text repeated on every page',
      codeLine: 3,
      highlights: Object.keys(noiseStatus),
      metrics: { 'repeated lines found': noise.size },
      explanation: 'The running header and the "Page n of 2" footer appear on every page at the same height. They carry no content, and inside a chunk they are noise.',
    }),
    makeStep({
      state: { caption, width: page.width, height: page.height, boxes: base(new Map(), { ...noiseStatus, ...tableStatus }), text: tables.map((t) => t.cells.map((r) => r.join(' | ')).join('\n')).join('\n\n') },
      operation: 'find the table',
      codeLine: 4,
      highlights: Object.keys(tableStatus),
      metrics: { 'tables found': tables.length, 'table rows': tables.reduce((a, t) => a + t.cells.length, 0) },
      explanation: 'Rows of three or more short pieces whose left edges line up from row to row form a table. Each row is kept together, and the first row becomes the header.',
    }),
    makeStep({
      state: { caption, width: page.width, height: page.height, boxes: base(layoutOrder, { ...noiseStatus, ...tableStatus }), text: pageText },
      operation: 'read each column top to bottom, join lines, fix hyphens',
      codeLine: 5,
      highlights: [...layoutOrder.keys()],
      metrics: summary(report(result.text)),
      explanation: 'Text left of the middle gap is the left column, text right of it the right column: read the whole left column, then the right one. Lines become paragraphs, and "appoint-" + "ment" becomes "appointment".',
    }),
  ];
  return { steps, result };
}
