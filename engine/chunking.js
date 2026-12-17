// Chunking: cutting a long document into passages small enough to embed and
// retrieve. Three strategies:
//   fixed    – every N words, with an overlap of M words
//   sentence – whole sentences, grouped up to a word limit (optional sentence overlap)
//   heading  – one chunk per section, split at Markdown headings (# / ##)
// Every chunk records its character offsets into the original text so a
// visualization can highlight exactly where it came from.
//
// Simplification: real systems usually count tokens rather than words, and
// sentence splitting needs care with abbreviations ("e.g.") and numbers.

import { makeStep } from './trace.js';

/**
 * @typedef {{ index: number, start: number, end: number, text: string, wordCount: number,
 *             overlapStart: number|null, heading?: string }} Chunk
 *   `overlapStart`: character offset where this chunk stops repeating the previous one (null = no overlap).
 */

/** Words with their character offsets. */
export function wordSpans(text) {
  return [...text.matchAll(/\S+/g)].map((m) => ({ word: m[0], start: m.index, end: m.index + m[0].length }));
}

/**
 * Sentences with offsets. A sentence ends at . ! or ? followed by whitespace,
 * or at a line break. A "." inside "3.5" or "acme-cycles.example" is not an end.
 */
export function sentenceSpans(text) {
  const spans = [];
  for (const line of text.matchAll(/[^\n]+/g)) {
    const lineStart = line.index;
    const ends = [...line[0].matchAll(/[.!?]+(?=\s)/g)].map((m) => m.index + m[0].length);
    let from = 0;
    for (const to of [...ends, line[0].length]) {
      const piece = line[0].slice(from, to);
      const lead = piece.length - piece.trimStart().length;
      const trimmed = piece.trim();
      if (trimmed) spans.push({ text: trimmed, start: lineStart + from + lead, end: lineStart + from + lead + trimmed.length });
      from = to;
    }
  }
  return spans;
}

const countWords = (s) => (s.match(/\S+/g) ?? []).length;

/**
 * Fixed-size chunks of `size` words, each starting `size - overlap` words after the previous one.
 * @param {string} text
 * @param {{ size: number, overlap?: number }} opts
 * @returns {Chunk[]}
 */
export function chunkFixed(text, { size, overlap = 0 }) {
  if (!Number.isInteger(size) || size < 1) throw new RangeError('Chunk size must be a whole number of at least 1 word');
  if (!Number.isInteger(overlap) || overlap < 0) throw new RangeError('Overlap must be a whole number ≥ 0');
  if (overlap >= size) throw new RangeError('Overlap must be smaller than the chunk size, or chunking would never move forward');
  const words = wordSpans(text);
  const chunks = [];
  const stride = size - overlap;
  for (let i = 0; i < words.length; i += stride) {
    const slice = words.slice(i, i + size);
    const start = slice[0].start;
    const end = slice.at(-1).end;
    const prev = chunks.at(-1);
    chunks.push({
      index: chunks.length,
      start,
      end,
      text: text.slice(start, end),
      wordCount: slice.length,
      overlapStart: prev && prev.end > start ? prev.end : null,
    });
    if (i + size >= words.length) break; // last chunk reached the end
  }
  return chunks;
}

/**
 * Group whole sentences until adding the next would exceed `maxWords`.
 * A single sentence longer than maxWords becomes its own chunk.
 * @param {string} text
 * @param {{ maxWords: number, overlapSentences?: number }} opts
 * @returns {Chunk[]}
 */
export function chunkSentences(text, { maxWords, overlapSentences = 0 }) {
  if (!Number.isInteger(maxWords) || maxWords < 1) throw new RangeError('Maximum words must be a whole number of at least 1');
  if (!Number.isInteger(overlapSentences) || overlapSentences < 0) throw new RangeError('Sentence overlap must be a whole number ≥ 0');
  const sentences = sentenceSpans(text).filter((s) => !s.text.startsWith('#'));
  const chunks = [];
  let i = 0;
  while (i < sentences.length) {
    let j = i;
    let words = 0;
    while (j < sentences.length && (j === i || words + countWords(sentences[j].text) <= maxWords)) {
      words += countWords(sentences[j].text);
      j++;
    }
    const start = sentences[i].start;
    const end = sentences[j - 1].end;
    const prev = chunks.at(-1);
    chunks.push({
      index: chunks.length,
      start,
      end,
      text: text.slice(start, end),
      wordCount: words,
      overlapStart: prev && prev.end > start ? prev.end : null,
    });
    if (j >= sentences.length) break;
    // step back for overlap, but always move forward at least one sentence
    i = Math.max(j - overlapSentences, i + 1);
  }
  return chunks;
}

/**
 * One chunk per Markdown section (a line starting with # or ##). The heading
 * line is kept in the chunk so it stays meaningful on its own.
 * @param {string} text
 * @returns {Chunk[]}
 */
export function chunkHeadings(text) {
  const headings = [...text.matchAll(/^#{1,6} .*$/gm)];
  if (headings.length === 0) {
    const t = text.trim();
    return t ? [{ index: 0, start: text.indexOf(t), end: text.indexOf(t) + t.length, text: t, wordCount: countWords(t), overlapStart: null }] : [];
  }
  const chunks = [];
  headings.forEach((h, k) => {
    const start = h.index;
    const rawEnd = k + 1 < headings.length ? headings[k + 1].index : text.length;
    const body = text.slice(start, rawEnd).trimEnd();
    const heading = h[0].replace(/^#+\s*/, '');
    // Skip a heading with no body (e.g. a document title directly followed by a section).
    if (body.split('\n').slice(1).join('\n').trim() === '') return;
    chunks.push({ index: chunks.length, start, end: start + body.length, text: body, wordCount: countWords(body), overlapStart: null, heading });
  });
  return chunks;
}

/**
 * Run a strategy and record a trace with one step per chunk.
 * @param {string} text
 * @param {{ strategy: 'fixed'|'sentence'|'heading', size?: number, overlap?: number, maxWords?: number, overlapSentences?: number }} opts
 */
export function traceChunking(text, opts) {
  if (typeof text !== 'string' || text.trim() === '') throw new RangeError('Enter some text to chunk');
  const { strategy } = opts;
  let chunks;
  let how;
  if (strategy === 'fixed') {
    chunks = chunkFixed(text, { size: opts.size, overlap: opts.overlap ?? 0 });
    how = `every ${opts.size} words, overlapping by ${opts.overlap ?? 0}`;
  } else if (strategy === 'sentence') {
    chunks = chunkSentences(text, { maxWords: opts.maxWords, overlapSentences: opts.overlapSentences ?? 0 });
    how = `whole sentences, up to ${opts.maxWords} words per chunk`;
  } else if (strategy === 'heading') {
    chunks = chunkHeadings(text);
    how = 'one chunk per heading';
  } else throw new RangeError(`Unknown strategy: ${strategy}`);

  const totalWords = countWords(text);
  const steps = [
    makeStep({
      state: { text, chunks: [], current: null },
      operation: 'the whole document',
      codeLine: 1,
      metrics: { words: totalWords, chunks: 0 },
      explanation: `The document has ${totalWords} words — too long to embed as one passage. We will cut it ${how}.`,
    }),
  ];
  chunks.forEach((c, i) => {
    const cut = text.slice(c.end, c.end + 40);
    const midSentence = strategy === 'fixed' && !/[.!?]$/.test(c.text) && c.end < text.length;
    steps.push(
      makeStep({
        state: { text, chunks: chunks.slice(0, i + 1), current: i },
        operation: `chunk ${i + 1}`,
        codeLine: 2,
        highlights: [i],
        metrics: { words: totalWords, chunks: i + 1, 'words in chunk': c.wordCount },
        explanation:
          (c.overlapStart !== null ? 'This chunk starts by repeating the end of the previous one (the overlap), so text near the cut appears in both. ' : '') +
          (c.heading ? `Section "${c.heading}" becomes one chunk, heading included. ` : '') +
          (midSentence ? `It ends in the middle of a sentence ("…${c.text.split(/\s+/).slice(-3).join(' ')} | ${cut.trim().split(/\s+/).slice(0, 3).join(' ')}…"), which can separate a fact from its context.` : `It holds ${c.wordCount} words.`),
      }),
    );
  });
  const sizes = chunks.map((c) => c.wordCount);
  steps.push(
    makeStep({
      state: { text, chunks, current: null },
      operation: 'done',
      codeLine: 3,
      highlights: chunks.map((c) => c.index),
      metrics: { words: totalWords, chunks: chunks.length, 'smallest chunk': Math.min(...sizes), 'largest chunk': Math.max(...sizes) },
      explanation: `${chunks.length} chunks, from ${Math.min(...sizes)} to ${Math.max(...sizes)} words. Each one will be embedded and stored separately.`,
    }),
  );
  return { steps, chunks };
}
