// Document parsing (Module 8): turn positioned pieces of text (what a PDF
// library gives you) into clean, ordered text.
//
// Three readers, from worst to best:
//   fileOrderText  – text in the order the file stores it
//   rowOrderText   – top to bottom, left to right (mixes two columns line by line)
//   parseLayout    – removes repeated headers/footers, finds tables and
//                    columns, joins lines into paragraphs and fixes words
//                    broken with a hyphen at the end of a line.
//
// The layout reader uses simple geometric rules that suit the course's
// sample document. Real parsers (and layout models) handle far messier
// pages, scanned images (which need OCR first), rotated text and so on.

/**
 * @typedef {{ id: string, x: number, y: number, w: number, h: number, size: number, text: string }} Box
 * @typedef {{ number: number, width: number, height: number, boxes: readonly Box[] }} Page
 */

const SAME_ROW = 3; // points: boxes whose y differs by less than this are on one row
const SAME_X = 5; // points: table cells line up within this
const PARAGRAPH_GAP = 1.5; // a gap bigger than 1.5 line heights starts a new paragraph

/** The text in the order the file stores it, one box per line. */
export function fileOrderText(pages) {
  return pages.map((p) => p.boxes.map((b) => b.text).join('\n')).join('\n');
}

/** Group boxes into rows (similar y), each row sorted left to right. */
export function groupRows(boxes) {
  const rows = [];
  for (const b of [...boxes].sort((a, c) => a.y - c.y || a.x - c.x)) {
    const row = rows.find((r) => Math.abs(r.y - b.y) < SAME_ROW);
    if (row) row.boxes.push(b);
    else rows.push({ y: b.y, boxes: [b] });
  }
  for (const r of rows) r.boxes.sort((a, c) => a.x - c.x);
  return rows;
}

/** Top to bottom, left to right: each row's boxes joined by a space. */
export function rowOrderText(pages) {
  return pages.map((p) => groupRows(p.boxes).map((r) => r.boxes.map((b) => b.text).join(' ')).join('\n')).join('\n');
}

const shape = (text) => text.replace(/\d+/g, '#');

/**
 * Boxes that repeat on every page at the same height (after replacing digits
 * with #, so "Page 1 of 2" and "Page 2 of 2" match): running headers, footers
 * and page numbers.
 * @returns {Set<string>} box ids
 */
export function findRepeatedNoise(pages) {
  const ids = new Set();
  if (pages.length < 2) return ids;
  for (const b of pages[0].boxes) {
    const matches = pages.slice(1).map((p) => p.boxes.find((o) => Math.abs(o.y - b.y) < SAME_ROW && shape(o.text) === shape(b.text)));
    if (matches.every(Boolean)) [b, ...matches].forEach((m) => ids.add(m.id));
  }
  return ids;
}

/** The most common font size: the body text size. */
export function bodySize(boxes) {
  const counts = new Map();
  for (const b of boxes) counts.set(b.size, (counts.get(b.size) ?? 0) + 1);
  return [...counts.entries()].sort((a, c) => c[1] - a[1] || a[0] - c[0])[0]?.[0] ?? 10;
}

/**
 * Find tables: two or more consecutive rows of body-size text with at least
 * three cells each, whose cells start at the same x positions.
 * @returns {{ y: number, cells: string[][], ids: string[] }[]}
 */
export function findTables(boxes) {
  const rows = groupRows(boxes).filter((r) => r.boxes.length >= 3);
  const tables = [];
  let current = null;
  for (const r of rows) {
    const xs = r.boxes.map((b) => b.x);
    const fits = current && current.xs.length === xs.length && current.xs.every((x, i) => Math.abs(x - xs[i]) < SAME_X);
    if (fits) current.rows.push(r);
    else {
      if (current && current.rows.length >= 2) tables.push(current);
      current = { xs, rows: [r] };
    }
  }
  if (current && current.rows.length >= 2) tables.push(current);
  return tables.map((t) => ({ y: t.rows[0].y, cells: t.rows.map((r) => r.boxes.map((b) => b.text)), ids: t.rows.flatMap((r) => r.boxes.map((b) => b.id)) }));
}

/** A table as Markdown (first row = header). */
export function tableToMarkdown(cells) {
  const line = (row) => `| ${row.join(' | ')} |`;
  return [line(cells[0]), line(cells[0].map(() => '---')), ...cells.slice(1).map(line)].join('\n');
}

/**
 * Join lines into paragraphs. A line ending in "-" followed by a line that
 * starts with a lower-case letter is a word broken across lines: join without
 * the hyphen. A vertical gap bigger than 1.5 lines starts a new paragraph.
 * @param {Box[]} lines in reading order
 * @returns {string[]} paragraphs
 */
export function joinLines(lines) {
  const paragraphs = [];
  let text = '';
  let prev = null;
  for (const b of lines) {
    if (prev && b.y - prev.y > PARAGRAPH_GAP * prev.h * 1.2) {
      paragraphs.push(text);
      text = '';
    }
    if (!text) text = b.text;
    else if (/[a-z]-$/.test(text) && /^[a-z]/.test(b.text)) text = text.slice(0, -1) + b.text;
    else text = `${text} ${b.text}`;
    prev = b;
  }
  if (text) paragraphs.push(text);
  return paragraphs;
}

/**
 * The layout-aware reader.
 * @param {Page[]} pages
 * @returns {{ text: string, blocks: { kind: 'heading'|'paragraph'|'table', text: string, ids: string[], column?: 'left'|'right'|'full' }[], noise: string[], order: string[] }}
 *   `order` lists box ids in reading order (noise excluded).
 */
export function parseLayout(pages) {
  const noiseIds = findRepeatedNoise(pages);
  const blocks = [];
  for (const page of pages) {
    const boxes = page.boxes.filter((b) => !noiseIds.has(b.id));
    const body = bodySize(boxes);
    const tables = findTables(boxes.filter((b) => b.size === body));
    const inTable = new Set(tables.flatMap((t) => t.ids));
    const gutter = page.width / 2;
    const side = (b) => (b.x + b.w <= gutter ? 'left' : b.x >= gutter ? 'right' : 'full');
    // Items in vertical order: headings, full-width lines, tables, and runs of two-column text.
    const items = [
      ...tables.map((t) => ({ y: t.y, kind: 'table', table: t })),
      ...boxes.filter((b) => !inTable.has(b.id)).map((b) => ({ y: b.y, kind: b.size > body ? 'heading' : side(b) === 'full' ? 'full' : 'column', box: b })),
    ].sort((a, c) => a.y - c.y || (a.box?.x ?? 0) - (c.box?.x ?? 0));
    let run = [];
    const flushText = (lines, column) => {
      for (const para of joinLines(lines)) blocks.push({ kind: 'paragraph', text: para, ids: lines.map((l) => l.id), column });
    };
    const flushColumns = () => {
      if (run.length === 0) return;
      for (const s of ['left', 'right']) {
        const lines = run.filter((b) => side(b) === s).sort((a, c) => a.y - c.y);
        if (lines.length) flushText(lines, s);
      }
      run = [];
    };
    let fullRun = [];
    const flushFull = () => {
      if (fullRun.length) flushText(fullRun, 'full');
      fullRun = [];
    };
    for (const it of items) {
      if (it.kind === 'column') {
        flushFull();
        run.push(it.box);
        continue;
      }
      flushColumns();
      if (it.kind === 'full') fullRun.push(it.box);
      else {
        flushFull();
        if (it.kind === 'heading') blocks.push({ kind: 'heading', text: `${it.box.size >= body + 6 ? '#' : '##'} ${it.box.text}`, ids: [it.box.id] });
        else blocks.push({ kind: 'table', text: tableToMarkdown(it.table.cells), ids: it.table.ids });
      }
    }
    flushColumns();
    flushFull();
  }
  // Paragraph ids list every line of a column; keep each id once, in first-seen order.
  const order = [...new Set(blocks.flatMap((b) => b.ids))];
  return {
    text: blocks.map((b) => b.text).join('\n\n'),
    blocks,
    noise: pages.flatMap((p) => p.boxes.filter((b) => noiseIds.has(b.id)).map((b) => b.text)),
    order,
  };
}

/**
 * How well a reader kept the document intact, measured against what a person
 * would type out.
 * @param {string} text the reader's output
 * @param {{ sentences: readonly string[], tableRows: readonly (readonly string[])[], noise: readonly string[] }} truth
 */
export function parsingReport(text, truth) {
  const flat = text.replace(/\s+/g, ' ');
  const lines = text.split('\n');
  const rowIntact = (cells) =>
    lines.some((line) => {
      let from = 0;
      for (const c of cells) {
        const at = line.indexOf(c, from);
        if (at < 0) return false;
        from = at + c.length;
      }
      return true;
    });
  const sentences = truth.sentences.filter((s) => flat.includes(s));
  const rows = truth.tableRows.filter(rowIntact);
  const noise = truth.noise.filter((n) => text.includes(n));
  return {
    sentencesIntact: sentences.length,
    sentencesTotal: truth.sentences.length,
    rowsIntact: rows.length,
    rowsTotal: truth.tableRows.length,
    noiseLeft: noise.length,
    brokenSentences: truth.sentences.filter((s) => !flat.includes(s)),
  };
}
