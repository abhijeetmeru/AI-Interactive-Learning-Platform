// A two-page PDF as a PDF library would hand it to you: positioned pieces of
// text (one per line), NOT paragraphs, columns or tables. The document is the
// fictional "Acme Service Centre Price List 2026"; every price is invented.
//
// Coordinates are in points from the top-left corner of a 600 × 800 page;
// `size` is the font size. `boxes` are listed in the order the program that
// made the PDF happened to write them ("file order"). In this file the right
// column was written before the left one, and the table column by column:
// real PDFs are often just as unhelpful, because the format only promises
// where text is drawn, not the order to read it in.

const W = 600;
const H = 800;
const L = 40; // left column x
const R = 320; // right column x
const COL_W = 240;
const LINE = 14;

const box = (id, x, y, w, text, size = 10) => ({ id, x, y, w, h: Math.round(size * 1.2), size, text });

const header = (p) => box(`p${p}-header`, L, 24, 520, 'Acme Cycles · Service Price List 2026', 8);
const footer = (p) => box(`p${p}-footer`, 270, 768, 60, `Page ${p} of 2`, 8);

const leftLines = [
  'Book a service at any Acme service',
  'centre or on our website. Bring your',
  'invoice if the work may be covered by',
  'warranty. We confirm your appoint-',
  'ment by SMS the day before.',
];
const rightLines = [
  'Every service includes a safety check',
  'of brakes, tyres, lights and battery.',
  'Parts are charged separately at the',
  'prices shown in the shop. Bikes not',
  'collected within 14 days incur a fee.',
];
const tableRows = [
  ['Service', 'Time', 'Price (₹)'],
  ['Basic tune-up', '45 min', '1,200'],
  ['Brake pad replacement', '30 min', '1,500'],
  ['Wheel truing', '40 min', '900'],
  ['Battery health check', '20 min', '600'],
];
const TABLE_X = [L, 300, 440];
const TABLE_W = [240, 120, 120];
const TABLE_Y0 = 300;

const page1Boxes = [
  header(1),
  box('p1-title', L, 64, 520, 'Service prices and booking', 16),
  ...rightLines.map((t, i) => box(`p1-right-${i + 1}`, R, 104 + i * LINE, COL_W, t)),
  ...leftLines.map((t, i) => box(`p1-left-${i + 1}`, L, 104 + i * LINE, COL_W, t)),
  box('p1-table-title', L, 270, 520, 'Standard services', 12),
  // the table, written column by column
  ...[0, 1, 2].flatMap((c) => tableRows.map((row, r) => box(`p1-cell-${r}-${c}`, TABLE_X[c], TABLE_Y0 + r * 20, TABLE_W[c], row[c]))),
  footer(1),
];

const page2Lines = [
  'Warranty repairs are free at authorised',
  'Acme service centres when you show the',
  'original invoice. Wear parts such as',
  'brake pads and tyres are always charged.',
];
const page2Boxes = [
  header(2),
  box('p2-title', L, 64, 520, 'Warranty repairs', 16),
  ...page2Lines.map((t, i) => box(`p2-line-${i + 1}`, L, 104 + i * LINE, 520, t)),
  footer(2),
];

/** @type {readonly { number: number, width: number, height: number, boxes: readonly ReturnType<typeof box>[] }[]} */
export const PRICE_LIST_PAGES = Object.freeze([
  { number: 1, width: W, height: H, boxes: Object.freeze(page1Boxes) },
  { number: 2, width: W, height: H, boxes: Object.freeze(page2Boxes) },
]);

/** What a careful person would type out: the sentences and table rows the parser should keep intact. */
export const PRICE_LIST_TRUTH = Object.freeze({
  sentences: Object.freeze([
    'Book a service at any Acme service centre or on our website.',
    'Bring your invoice if the work may be covered by warranty.',
    'We confirm your appointment by SMS the day before.',
    'Every service includes a safety check of brakes, tyres, lights and battery.',
    'Parts are charged separately at the prices shown in the shop.',
    'Bikes not collected within 14 days incur a fee.',
    'Warranty repairs are free at authorised Acme service centres when you show the original invoice.',
    'Wear parts such as brake pads and tyres are always charged.',
  ]),
  tableRows: Object.freeze(tableRows.slice(1).map((r) => Object.freeze([...r]))),
  noise: Object.freeze(['Acme Cycles · Service Price List 2026', 'Page 1 of 2', 'Page 2 of 2']),
});
