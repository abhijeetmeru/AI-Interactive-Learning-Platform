// Small "child" chunks: one sentence per chunk, cut from each Acme passage.
// Module 8 uses them twice: Contextual Retrieval (a sentence on its own has
// lost its document and heading) and Parent-Child Chunking (match a precise
// sentence, hand the model its whole section).
//
// Chunk ids are `<passage id>#<sentence number from 1>`.

import { sentenceSpans } from '../chunking.js';

/**
 * Split text into sentences. Like `sentenceSpans`, but a single capital
 * letter followed by "." (an initial, as in "Meera K. reported") does not end
 * a sentence. Plain sentenceSpans would cut "Customer Meera K." off on its own.
 * @param {string} text
 * @returns {string[]}
 */
export function splitSentences(text) {
  const out = [];
  for (const s of sentenceSpans(text)) {
    const prev = out[out.length - 1];
    if (prev !== undefined && /(?:^|\s)[A-Z]\.$/.test(prev)) out[out.length - 1] = `${prev} ${s.text}`;
    else out.push(s.text);
  }
  return out;
}

/**
 * One chunk per sentence of every passage, with its parent passage's metadata.
 * @param {{ id: string, docId: string, docTitle: string, heading: string, page: number, text: string, access?: string }[]} passages
 * @returns {{ id: string, parentId: string, docId: string, docTitle: string, heading: string, page: number, n: number, text: string, access?: string }[]}
 */
export function sentenceChunks(passages) {
  return passages.flatMap((p) =>
    splitSentences(p.text).map((text, i) => ({ id: `${p.id}#${i + 1}`, parentId: p.id, docId: p.docId, docTitle: p.docTitle, heading: p.heading, page: p.page, n: i + 1, text, access: p.access })),
  );
}

/** The parent passage id of a child chunk id ("trail-charging#2" → "trail-charging"). */
export const parentOf = (chunkId) => String(chunkId).replace(/#\d+$/, '');
