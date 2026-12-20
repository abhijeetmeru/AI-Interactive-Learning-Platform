// Lesson #40 — Document Parsing.

import { fileOrderText, rowOrderText, parseLayout, parsingReport, findRepeatedNoise, findTables, joinLines, groupRows } from '../../engine/parsing/layout.js';
import { traceParsing } from '../../engine/parsing/parse-trace.js';
import { chunkFixed } from '../../engine/chunking.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { PRICE_LIST_PAGES, PRICE_LIST_TRUTH } from '../../data/acme/price-list-pdf.js';

const P = PRICE_LIST_PAGES;
const T = PRICE_LIST_TRUTH;
const reports = () => ({ file: parsingReport(fileOrderText(P), T), rows: parsingReport(rowOrderText(P), T), layout: parsingReport(parseLayout(P).text, T) });
/** Which fixed 30-word chunk holds a string (first match), or -1. */
const chunkOf = (text, s) => chunkFixed(text, { size: 30 }).findIndex((c) => c.text.replace(/\s+/g, ' ').includes(s));

export default {
  id: 'document-parsing',
  topic: 40,
  title: 'Document Parsing',
  track: 'rag',
  level: 'intermediate',
  module: 8,
  minutes: 35,
  summary: 'Before you can chunk a PDF you must turn it into clean text, and a PDF does not store paragraphs, columns or tables: only pieces of text with positions. Naive extraction interleaves columns, scatters tables and keeps page headers. Layout-aware parsing restores reading order, tables and paragraphs, and everything downstream depends on it.',
  checked: [
    { subject: 'PDF.js text extraction API (getTextContent, TextItem: str, dir, transform, width, height, fontName, hasEOL)', version: 'pdfjs-dist 4.1.392 type definitions', date: '2026-12-20', source: 'https://app.unpkg.com/pdfjs-dist@4.1.392/files/types/src/display/api.d.ts' },
  ],
  objectives: [
    'Explain why text pulled from a PDF can come out in the wrong order, and recognise the three classic failures: interleaved columns, scattered tables, repeated headers and footers.',
    'Describe the steps of layout-aware parsing: remove repeated text, find tables, read columns in order, join lines and fix hyphenation.',
    'Measure a parser against a hand-typed version of the document, and explain how parsing errors damage chunking and retrieval.',
  ],
  prerequisites: ['chunking-strategies'],
  related: ['multimodal-inputs', 'contextual-retrieval', 'citations'],
  keyTerms: [
    { term: 'document parsing', definition: 'Turning a file (PDF, scan, slide deck, web page) into clean, ordered text with its structure (headings, paragraphs, tables) before chunking.' },
    { term: 'text box', definition: 'A piece of text with a position on the page, as a PDF library returns it. A line, a word or a table cell can each be one.' },
    { term: 'reading order', definition: 'The order a person would read the page in: down the left column, then down the right, tables row by row.' },
    { term: 'layout-aware parsing', definition: 'Parsing that uses positions, sizes and alignment to rebuild reading order, columns, headings and tables, instead of reading text in file order.' },
    { term: 'running header', definition: 'Text repeated at the top (header) or bottom (footer) of every page, such as the document title or "Page 2 of 9". Useless, and noisy, inside chunks.' },
    { term: 'OCR', definition: 'Optical character recognition: reading text from an image. Scanned PDFs and photos have no text layer at all until OCR creates one.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Turn a PDF with headings, tables and two columns into clean text without scrambling the table.' },
      { type: 'p', text: 'Imagine someone reads a two-column newspaper page to you by going straight across: the first line of the left column, then the first line of the right column, then the second line of each… Every word is right and the result is nonsense. That is what naive PDF extraction often does. [[Document parsing]] is the step that reads the page the way a person would.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'A PDF is a set of drawing instructions: "draw this text at this position, in this font". It promises how the page *looks*, not which piece comes next. Libraries hand you [[text box]]es: text plus coordinates. In Mozilla\u2019s PDF.js, for example, `page.getTextContent()` returns items with the text (`str`), a position matrix (`transform`), a `width`, a `height` and whether a line break follows (`hasEOL`).' },
      {
        type: 'code',
        lang: 'javascript',
        readOnly: 'Reference only: PDF.js (pdfjs-dist 4.x) is not part of this course. Run it locally with your own PDF.',
        code: `const page = await pdf.getPage(1);
const { items } = await page.getTextContent();
for (const item of items) console.log(item.str, item.transform, item.width, item.height, item.hasEOL);`,
        notes: [
          { line: 2, text: '`items` come in the order the file stores them, which need not be reading order.' },
          { line: 3, text: 'Everything else (columns, paragraphs, tables) has to be worked out from these positions.' },
        ],
      },
      { type: 'p', text: 'Parsing turns those boxes into text in [[reading order]], with headings, paragraphs and tables intact. This lesson\u2019s sample is a fictional two-page "Acme Service Centre Price List 2026": **36** text boxes, with a two-column introduction, a four-row price table, a [[running header]] and page-number footers.' },
      { type: 'label', kind: 'illustrative' },
      { type: 'p', text: 'The sample page and its file order were made up for teaching, but the failures it shows are the common ones. The measure is simple: compared with what a person would type out, how many of the 8 sentences and 4 table rows survive intact, and how many header or footer lines are left in?' },
    ],
    whyNeeded: [
      { type: 'p', text: 'Every later step works on the parsed text. If the text is scrambled, chunking, embedding, keyword search and citations all inherit the damage:' },
      {
        type: 'list',
        items: [
          '**Interleaved columns** create sentences that never existed ("Book a service at any Acme service Every service includes a safety check") and break the real ones.',
          '**Scattered tables** separate values from their labels. In file order, all services come first and all prices later, so "Brake pad replacement" and "1,500" end up in different chunks.',
          '**Running headers and footers** repeat in many chunks. They add noise words and tokens, and can make unrelated chunks look similar.',
          '**Broken words**: "appoint-" at the end of one line and "ment" on the next is not the word "appointment" until someone joins it.',
        ],
      },
      { type: 'p', text: 'None of this shows up as an error. The pipeline runs, the answers are just worse, which is why it is worth measuring the parser on its own.' },
    ],
    predict: [
      {
        type: 'predict',
        question: 'You read the price list\u2019s first page top to bottom, left to right: every row of boxes joined by spaces. What happens to the two-column introduction?',
        checkId: 'rows-glue',
        options: [
          { text: 'Each line of the left column is glued to the line beside it in the right column', correct: true, explain: 'Both columns start at the same height, so each "row" holds one line from each: "Book a service at any Acme service Every service includes a safety check".' },
          { text: 'It comes out correctly, because left-to-right is normal reading order', explain: 'Left-to-right across the whole page crosses the gap between the columns.' },
          { text: 'The right column is lost', explain: 'Nothing is lost; it is mixed in, line by line.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**Reader 1, file order.** Take the boxes as the file stores them. In this file, the right column was written first and the table column by column (all services, then all times, then all prices).' },
      { type: 'p', text: '**Reader 2, top to bottom, left to right.** Group boxes with (almost) the same height into rows, sort each row left to right, join with spaces. Tables come out right; columns are interleaved.' },
      { type: 'p', text: '**Reader 3, layout-aware.** [[Layout-aware parsing]] here takes five steps:' },
      {
        type: 'list',
        ordered: true,
        items: [
          '**Remove repeated text.** A box whose text (with digits replaced by #) appears at the same height on every page is a header or footer: "Acme Cycles · Service Price List 2026" and "Page # of 2". Here that is **4** boxes.',
          '**Find headings** by font size: bigger than the body text (10 pt) means heading.',
          '**Find tables:** two or more rows of at least three body-size boxes whose left edges line up row after row. Here: **1** table of **5** rows (header + 4), written out as a Markdown table.',
          '**Find columns:** boxes that end left of the page\u2019s middle are the left column, boxes that start right of it the right column. Read the whole left column, then the right.',
          '**Join lines into paragraphs:** a line ending in a letter + "-" followed by a lower-case start is a broken word, so join without the hyphen; a big vertical gap starts a new paragraph.',
        ],
      },
      {
        type: 'table',
        caption: 'Measured against the hand-typed version (from the engine).',
        head: ['Reader', 'Sentences intact', 'Table rows intact', 'Header/footer lines left'],
        rows: [
          ['File order', '7 of 8', '0 of 4', '3 of 3'],
          ['Top to bottom, left to right', '2 of 8', '4 of 4', '3 of 3'],
          ['Layout-aware', '8 of 8', '4 of 4', '0 of 3'],
        ],
      },
      { type: 'p', text: 'Each naive reader fails differently. File order happens to keep paragraphs (each column was stored line by line) but loses the table and leaves "appoint- ment" broken. Row order keeps the table but breaks 6 sentences. Only the layout-aware reader keeps everything and drops the noise.' },
      {
        type: 'worked',
        title: 'What the chunker receives (checked against the engine)',
        checkId: 'chunk-split',
        steps: [
          { text: 'File-order text cut into 30-word chunks: chunk holding "Brake pad replacement"', value: 'chunk 3' },
          { text: 'Chunk holding its price "1,500"', value: 'chunk 4' },
          { text: 'Layout-aware text, 30-word chunks: row "| Brake pad replacement | 30 min | 1,500 |"', value: 'one chunk, one line' },
        ],
        result: 'With file order, no chunk can answer "How much is a brake pad replacement?": the label and the price were separated before chunking even started.',
      },
      { type: 'p', text: 'Good parsing also makes structure-aware chunking possible: with headings and tables marked, you can cut at headings and keep each table row together with its header row ([Chunking Strategies](#/lesson/chunking-strategies)).' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'These rules suit this sample, not every document. Real pages have tables without ruling lines, cells spanning several columns, rotated text, footnotes, captions, three columns or none. Scanned PDFs and photos contain no text at all until [[OCR]] reads it from the image. Production pipelines use dedicated parsing tools or layout-detection models, and some send page images to a multimodal model ([Multimodal Inputs](#/lesson/multimodal-inputs)). Whatever you use, check its output against a few hand-typed pages.',
      },
    ],
    visual: [
      { type: 'p', text: 'Step through the three readers on page 1. The numbers show the reading order; watch the text on the right that a chunker would receive.' },
      { type: 'viz', id: 'parsing' },
    ],
    code: [
      { type: 'p', text: 'The playground has the two pages as text boxes (`ai.pdf.pages`), the three readers and the report against the hand-typed truth.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'dp-three',
            title: 'Three readers, one report',
            description: 'Read the same PDF three ways and measure each.',
            code: `const readers = {
  'file order': ai.pdf.fileOrderText(ai.pdf.pages),
  'rows': ai.pdf.rowOrderText(ai.pdf.pages),
  'layout-aware': ai.pdf.parseLayout(ai.pdf.pages).text,
};
for (const [name, text] of Object.entries(readers)) {
  const r = ai.pdf.report(text, ai.pdf.truth);
  console.log(name.padEnd(13), 'sentences', r.sentencesIntact + '/' + r.sentencesTotal, ' table rows', r.rowsIntact + '/' + r.rowsTotal, ' noise left', r.noiseLeft);
}
console.log(readers['layout-aware']);
`,
          },
          {
            id: 'dp-boxes',
            title: 'Look at the raw boxes',
            description: 'What a PDF library hands you: text and positions.',
            code: `const page = ai.pdf.pages[0];
console.table(page.boxes.slice(0, 14).map((b) => ({ text: b.text, x: b.x, y: b.y, size: b.size })));
// Try: sort by y, then x, and print the first 6 lines yourself.
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Approach', 'Good at', 'Weak at'],
        rows: [
          ['Plain text extraction (file order)', 'Fast, no setup', 'Any page whose file order is not reading order'],
          ['Position sorting (rows)', 'Simple tables, single columns', 'Multi-column pages'],
          ['Rule-based layout parsing', 'Predictable documents you control', 'Messy or varied layouts; rules need upkeep'],
          ['Layout models / parsing tools', 'Varied documents, tables, headings', 'Setup, compute, still makes mistakes'],
          ['OCR first', 'Scans and photos (no text layer)', 'Recognition errors, especially in small print and tables'],
          ['Page image to a multimodal model', 'Charts, complex tables', 'Cost per page; can invent text; verify'],
        ],
      },
      { type: 'p', text: 'Clean text is also shorter: the layout-aware output is **186** tokens against **213** for file order (o200k tokenizer), mostly because the repeated header and footers are gone. Small here, but a running header on every page of a long manual repeats in many chunks.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Trusting file order.** It is whatever the program that made the PDF wrote first.',
          '**Reading straight across columns.** Row sorting glues two paragraphs together line by line.',
          '**Flattening tables into a list of words.** Keep each row together (Markdown, or "Service: Brake pad replacement; Time: 30 min; Price: ₹1,500").',
          '**Leaving running headers and page numbers in.** They repeat across chunks as pure noise.',
          '**Forgetting hyphenation.** "appoint- ment" matches neither "appointment" nor anything else.',
          '**Assuming a PDF has text.** Scans need OCR; check for an empty text layer.',
          '**Never looking at the output.** Parsing errors cause no exceptions; compare a few pages with a hand-typed version.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'A PDF stores positioned pieces of text, not paragraphs, columns or tables.',
          'File order scatters tables; row order interleaves columns; both keep running headers.',
          'Layout-aware parsing: remove repeated text, find headings and tables, read columns in order, join lines, fix hyphens.',
          'On the sample: layout-aware kept 8 of 8 sentences and 4 of 4 table rows with no noise; each naive reader broke something.',
          'Parsing errors silently damage every later step; measure the parser on its own.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'dp-why',
      type: 'predict',
      difficulty: 'easy',
      title: 'Why the order is wrong',
      task: 'Why can text extracted from a PDF come out in the wrong order?',
      expected: 'The underlying reason.',
      options: [
        { text: 'A PDF records where each piece of text is drawn, not the order to read the pieces in', correct: true, why: 'The file order is whatever the creating program wrote; reading order has to be reconstructed from positions.' },
        { text: 'PDF files are encrypted', why: 'Most are not, and encryption would hide the text, not reorder it.' },
        { text: 'Extraction libraries sort text alphabetically', why: 'They do not; they return the stored order.' },
      ],
      hints: ['What does a PDF promise: the look of the page, or the reading order?'],
      solution: { explanation: 'PDF is a page-drawing format. Positions are reliable; order is not.' },
    },
    {
      id: 'dp-glue',
      type: 'predict',
      difficulty: 'easy',
      title: 'The glued line',
      task: 'Reading page 1 top to bottom and left to right, what is the first line of the introduction?',
      expected: 'The line the row reader produces.',
      verify: () => rowOrderText([P[0]]).split('\n')[2],
      options: [
        { text: 'Book a service at any Acme service Every service includes a safety check', correct: true, why: 'Line 1 of the left column and line 1 of the right column share a height, so they become one row.' },
        { text: 'Book a service at any Acme service centre or on our website.', why: 'That is the real first sentence; the row reader never produces it.' },
        { text: 'Every service includes a safety check of brakes, tyres, lights and battery.', why: 'That is the right column\u2019s first sentence, which the row reader splits up.' },
      ],
      hints: ['Both columns start at y = 104.'],
      solution: { explanation: 'Two unrelated half-sentences glued together: a sentence that never existed in the document.' },
    },
    {
      id: 'dp-share',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Score the row reader',
      task: 'The row reader keeps 2 of the 8 sentences intact. What share of sentences does it break? Give 2 decimals.',
      expected: 'A fraction.',
      answer: 0.75,
      tolerance: 0.000001,
      verify: () => {
        const r = reports().rows;
        return (r.sentencesTotal - r.sentencesIntact) / r.sentencesTotal;
      },
      hints: ['(8 − 2) / 8.'],
      solution: { explanation: '6 / 8 = **0.75**: three quarters of the sentences are broken, although every table row is perfect.' },
    },
    {
      id: 'dp-noise',
      type: 'predict',
      difficulty: 'medium',
      title: 'What counts as repeated?',
      task: 'The rule removes text that appears at the same height on every page after replacing digits with #. Which boxes does it remove from the two pages?',
      expected: 'The removed boxes.',
      verify: () => [...findRepeatedNoise(P)].length === 4 ? 'Both headers and both "Page n of 2" footers' : 'Something else',
      options: [
        { text: 'Both headers and both "Page n of 2" footers', correct: true, why: 'The header text is identical on both pages; "Page 1 of 2" and "Page 2 of 2" both become "Page # of #".' },
        { text: 'Only the two headers', why: 'Without replacing digits, the footers would differ ("1" vs "2"), which is exactly why digits are replaced.' },
        { text: 'The page titles too', why: 'The titles differ ("Service prices and booking" vs "Warranty repairs"), so they stay.' },
      ],
      hints: ['What does "Page 2 of 2" become with digits replaced?'],
      solution: { explanation: '4 boxes: two headers and two footers. Replacing digits lets page numbers match across pages.' },
    },
    {
      id: 'dp-design',
      type: 'design',
      difficulty: 'medium',
      title: 'A scanned invoice',
      task: 'Customers upload photos of paper invoices as PDFs. Your text extractor returns almost nothing. What is the first step to add?',
      expected: 'The missing step.',
      options: [
        { text: 'OCR, to create the text that the image contains', correct: true, why: 'A photo or scan has no text layer; there is nothing to extract until OCR reads it.' },
        { text: 'A better column detector', why: 'There are no text boxes to arrange yet.' },
        { text: 'Bigger chunks', why: 'Chunking empty text gives empty chunks.' },
      ],
      hints: ['Is there any text in a photo?'],
      solution: { explanation: 'OCR first, then the same layout steps. Expect recognition errors, especially in small print and tables, and check a sample.' },
    },
    {
      id: 'dp-build',
      type: 'build',
      difficulty: 'hard',
      title: 'Find the running headers',
      task: 'Write `findRepeated(pages)` that returns the ids of boxes whose text, with every run of digits replaced by "#", appears on every page at almost the same height (|y difference| < 3). With a single page, return an empty list. Return ids sorted alphabetically.',
      expected: 'The four header and footer boxes; nothing for one page.',
      starter: `function findRepeated(pages) {
  // your code here
  return [];
}

console.log(findRepeated(ai.pdf.pages));
`,
      checkCode: `if (typeof findRepeated !== 'function') ai.check('defines findRepeated()', false, 'Define findRepeated(pages).');
else {
  ai.checkEqual('finds both headers and both footers', findRepeated(ai.pdf.pages), ['p1-footer', 'p1-header', 'p2-footer', 'p2-header']);
  ai.checkEqual('one page: nothing repeats', findRepeated([ai.pdf.pages[0]]), []);
  const moved = [ai.pdf.pages[0], { ...ai.pdf.pages[1], boxes: ai.pdf.pages[1].boxes.map((b) => (b.id === 'p2-footer' ? { ...b, y: b.y - 40 } : b)) }];
  ai.checkEqual('a footer at another height does not count', findRepeated(moved), ['p1-header', 'p2-header']);
}`,
      hints: ['Shape of a text: `t.replace(/\\d+/g, \'#\')`.', 'For each box on page 1, look for a match on every other page.'],
      solution: {
        code: `function findRepeated(pages) {
  if (pages.length < 2) return [];
  const shape = (t) => t.replace(/\\d+/g, '#');
  const ids = [];
  for (const b of pages[0].boxes) {
    const matches = pages.slice(1).map((p) => p.boxes.find((o) => Math.abs(o.y - b.y) < 3 && shape(o.text) === shape(b.text)));
    if (matches.every(Boolean)) ids.push(b.id, ...matches.map((m) => m.id));
  }
  return ids.sort();
}

console.log(findRepeated(ai.pdf.pages));
`,
        explanation: 'Same shape, same height, every page. Replacing digits catches page numbers; requiring the same height avoids removing a sentence that just happens to repeat in the body.',
      },
    },
    {
      id: 'dp-fix',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'appoint- ment',
      task: 'This line joiner leaves words broken across lines as "appoint- ment". Fix it: when a line ends with a letter followed by "-" and the next line starts with a lower-case letter, join them without the hyphen and without a space. Otherwise join with one space.',
      expected: '"appointment" restored; "e- Bike" (capital next) left alone.',
      starter: `function joinTwo(a, b) {
  return a + ' ' + b;
}

console.log(joinTwo('We confirm your appoint-', 'ment by SMS the day before.'));
`,
      checkCode: `ai.checkEqual('broken word rejoined', joinTwo('We confirm your appoint-', 'ment by SMS the day before.'), 'We confirm your appointment by SMS the day before.');
ai.checkEqual('capital after the hyphen: keep it', joinTwo('Acme e-', 'Bike range'), 'Acme e- Bike range');
ai.checkEqual('ordinary line break', joinTwo('Book a service at any Acme service', 'centre or on our website.'), 'Book a service at any Acme service centre or on our website.');`,
      hints: ['Test `/[a-z]-$/.test(a) && /^[a-z]/.test(b)`.', 'Then `a.slice(0, -1) + b`.'],
      solution: {
        code: `function joinTwo(a, b) {
  if (/[a-z]-$/.test(a) && /^[a-z]/.test(b)) return a.slice(0, -1) + b;
  return a + ' ' + b;
}

console.log(joinTwo('We confirm your appoint-', 'ment by SMS the day before.'));
`,
        explanation: 'A trailing hyphen before a lower-case continuation is a typesetting break, not part of the word. The capital-letter check avoids damaging real hyphenated names; no rule is perfect ("well-known" split at its hyphen loses the hyphen), which is why parsers are checked against real pages.',
      },
    },
  ],

  quiz: [
    {
      question: 'What does a PDF library\u2019s text extraction give you?',
      options: [
        { text: 'Pieces of text with positions, in the order the file stores them', correct: true, explain: 'For example PDF.js items: str, transform, width, height, hasEOL.' },
        { text: 'Paragraphs and tables, ready to chunk', explain: 'Structure has to be reconstructed; it is not stored as such.' },
        { text: 'An image of each page', explain: 'That is rendering; extraction returns the text layer.' },
      ],
    },
    {
      question: 'Which failure does reading top to bottom, left to right cause on a two-column page?',
      options: [
        { text: 'Lines from the two columns are interleaved, breaking sentences', correct: true, explain: 'On the sample, 6 of 8 sentences break.' },
        { text: 'Tables are scattered', explain: 'Row order actually keeps simple tables together (4 of 4 rows here).' },
        { text: 'Headers are removed', explain: 'Nothing is removed; headers stay in.' },
      ],
    },
    {
      question: 'Why remove running headers and footers?',
      options: [
        { text: 'They repeat in many chunks, adding noise words and tokens without content', correct: true, explain: 'They can also make unrelated chunks look similar.' },
        { text: 'They are copyrighted', explain: 'This is about retrieval quality, not rights.' },
        { text: 'Embedding models cannot read them', explain: 'They can; that is the problem: the noise gets embedded too.' },
      ],
    },
    {
      question: 'In file order, why could no chunk answer "How much is a brake pad replacement?"',
      options: [
        { text: 'The table was stored column by column, so the service and its price landed in different chunks', correct: true, explain: 'Chunk 3 has the service, chunk 4 the price.' },
        { text: 'The price was missing from the file', explain: 'It is there, just far from its label.' },
        { text: 'BM25 cannot match numbers', explain: 'It can; the problem is the separation.' },
      ],
    },
    {
      question: 'A scanned PDF returns no text. What does it need first?',
      options: [
        { text: 'OCR', correct: true, explain: 'A scan is an image; OCR creates the text layer.' },
        { text: 'Removing running headers', explain: 'There is no text yet to remove anything from.' },
        { text: 'A larger chunk size', explain: 'Chunk size cannot create text.' },
      ],
    },
  ],

  checks: [
    { id: 'box-count', compute: () => [P.map((p) => p.boxes.length), P.reduce((a, p) => a + p.boxes.length, 0), T.sentences.length, T.tableRows.length], expected: [[29, 7], 36, 8, 4] },
    {
      id: 'rows-glue',
      compute: () => rowOrderText([P[0]]).split('\n')[2],
      expected: 'Book a service at any Acme service Every service includes a safety check',
    },
    {
      id: 'reader-table',
      compute: () => {
        const r = reports();
        return ['file', 'rows', 'layout'].flatMap((k) => [r[k].sentencesIntact, r[k].rowsIntact, r[k].noiseLeft]);
      },
      expected: [7, 0, 3, 2, 4, 3, 8, 4, 0],
    },
    {
      id: 'file-order-broken',
      compute: () => [reports().file.brokenSentences, fileOrderText(P).includes('appoint-\nment')],
      expected: [['We confirm your appointment by SMS the day before.'], true],
    },
    {
      id: 'layout-steps',
      compute: () => {
        const noise = findRepeatedNoise(P);
        const tables = findTables(P[0].boxes.filter((b) => !noise.has(b.id) && b.size === 10));
        const r = parseLayout(P);
        return [noise.size, tables.length, tables[0].cells.length, r.blocks.filter((b) => b.kind === 'heading').map((b) => b.text), r.text.includes('appointment by SMS')];
      },
      expected: [4, 1, 5, ['# Service prices and booking', '## Standard services', '# Warranty repairs'], true],
    },
    {
      id: 'chunk-split',
      compute: () => {
        const file = fileOrderText(P);
        const layout = parseLayout(P).text;
        const row = '| Brake pad replacement | 30 min | 1,500 |';
        return [chunkOf(file, 'Brake pad replacement') + 1, chunkOf(file, '1,500') + 1, chunkOf(layout, 'Brake pad replacement') === chunkOf(layout, '1,500'), layout.split('\n').includes(row)];
      },
      expected: [3, 4, true, true],
    },
    {
      id: 'tokens',
      compute: async () => {
        const tk = await loadRealTokenizer();
        return [tk.count(parseLayout(P).text), tk.count(fileOrderText(P))];
      },
      expected: [186, 213],
    },
    {
      id: 'join-rule',
      compute: () => {
        const line = (y, text) => ({ id: text, x: 0, y, w: 10, h: 12, size: 10, text });
        return joinLines([line(0, 'We confirm your appoint-'), line(14, 'ment by SMS the day before.')]);
      },
      expected: ['We confirm your appointment by SMS the day before.'],
    },
    {
      id: 'trace',
      compute: () => {
        const t = traceParsing(P, T, 1);
        return [t.steps.length, groupRows(P[0].boxes).length];
      },
      expected: [5, 14],
    },
  ],
};
