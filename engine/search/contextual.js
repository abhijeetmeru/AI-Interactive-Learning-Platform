// Contextual Retrieval (Module 8): before indexing a chunk, prepend a short
// sentence that says where it comes from, so the chunk makes sense on its own.
// Anthropic's version (2024) asks a language model to write that sentence
// from the whole document; the course's Mock LLM writes a simple one from
// the document title, section heading and page (see `situateChunk`). The
// same context text is used for BOTH the keyword index and the embedding.

/** The instruction from Anthropic's "Introducing Contextual Retrieval" (2024-09-19), with the document and chunk in tags. */
export function situatePrompt(documentText, chunkText) {
  return [
    '<document>',
    documentText,
    '</document>',
    'Here is the chunk we want to situate within the whole document',
    '<chunk>',
    chunkText,
    '</chunk>',
    'Please give a short succinct context to situate this chunk within the overall document for the purposes of improving search retrieval of the chunk. Answer only with the succinct context and nothing else.',
  ].join('\n');
}

/**
 * The context sentence the course's simulated model writes for a chunk.
 * @param {{ docTitle: string, heading: string, page: number }} chunk
 */
export function situateChunk({ docTitle, heading, page }) {
  return `This chunk is from "${docTitle}", section "${heading}" (page ${page}).`;
}

/**
 * The text that gets indexed: context + chunk (or the chunk alone).
 * @param {{ text: string }} chunk
 * @param {string | null} context
 */
export function contextualText(chunk, context) {
  return context ? `${context} ${chunk.text}` : chunk.text;
}
