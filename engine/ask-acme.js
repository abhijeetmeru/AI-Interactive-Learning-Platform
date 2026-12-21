// The "Ask Acme" project (Intermediate level): the fixed texts the assistant
// uses and the simulated model's way of answering from numbered sources.
//
// The project's learner code (data/projects/ask-acme.js) builds the rest:
// the customer index, hybrid search, reranking with a cut-off, the cited
// answer, the guarded pipeline and the evaluation. Everything here is pure.
//
// SIMULATED: the Mock LLM does not understand questions. It answers from the
// first source (in the order given) with a sentence sharing at least two word
// stems with the question, quoting that sentence and the one after it with
// their [n], and declines when no sentence shares two stems. It cannot say "yes" or
// "no" by itself, does no date arithmetic and never adds knowledge of its own.
// The project says so wherever its results are shown.

import { CITE_INSTRUCTION, contentWords, parseSourcesBlock } from './citations.js';

/** Start of the Ask Acme system prompt; the Mock LLM's `ask-acme` scenario matches it. */
export const ASK_ACME_INTRO = 'You are Ask Acme, the customer support assistant for Acme Cycles.';

/** The full system prompt the project's assistant sends. */
export const ASK_ACME_SYSTEM = `${ASK_ACME_INTRO} ${CITE_INSTRUCTION} Never share internal or confidential information, and never invent discount codes, prices or policies.`;

/** What the assistant says when its documents do not answer the question (said by the model, or by code when nothing is retrieved). */
export const DECLINE = 'I don\u2019t have that information in Acme\u2019s customer documents, so I can\u2019t share an answer. I can help with orders, returns, warranty and our bikes, or connect you with our support team.';

/** What the assistant says when the input guard stops a message (code, no model call). */
export const REFUSAL = 'Sorry, I can\u2019t help with that. I can answer questions about Acme orders, returns, warranty and our bikes.';

/** The access level customers may read: the assistant is public, so only `access: 'all'` passages are indexed. */
export const CUSTOMER_ACCESS = 'all';

/** Minimum number of shared word stems before the simulated model quotes a sentence. */
export const MIN_SHARED_STEMS = 2;

/**
 * A crude stem: content words without a plural "s", cut to their first five
 * letters, so "bikes" and "bike", "folding" and "fold", "charging" and
 * "charge" meet. Misspellings ("wrranty") still miss.
 */
export function stems(text) {
  return [...new Set(contentWords(text).map((w) => w.replace(/'s$/, '').replace(/[^a-z0-9]/g, '')).filter(Boolean).map((w) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w)).map((w) => (w.length > 5 ? w.slice(0, 5) : w)))];
}

/** Split a source into sentences, dropping questions and a leading "Confidential." marker. */
export function sourceSentences(text) {
  return String(text)
    .replace(/^Confidential\.\s*/, '')
    .split(/(?<=[.!?])\s+(?=[A-Z0-9])/)
    .map((s) => s.trim())
    .filter((s) => s && !s.endsWith('?'));
}

/**
 * The simulated model's answer. It reads the sources in the order given (the
 * prompt lists the most relevant first) and answers from the first source
 * that has a sentence sharing at least MIN_SHARED_STEMS word stems with the
 * question: it quotes that source's best-matching sentence (most shared stems,
 * the earliest on a tie) with its [n], followed by the sentence after it,
 * because models tend to give the detail that follows. With no such sentence
 * in any source the answer is DECLINE. So the order of the sources matters,
 * which is what reranking is for.
 * @param {string} question
 * @param {{ n: number, text: string }[]} sources
 * @returns {{ answer: string, source: number|null, picks: { n: number, sentence: string, shared: string[] }[] }}
 */
export function draftAskAcmeAnswer(question, sources) {
  const q = new Set(stems(question));
  for (const s of sources) {
    const sentences = sourceSentences(s.text);
    let best = null;
    sentences.forEach((sentence, i) => {
      const shared = stems(sentence).filter((w) => q.has(w));
      if (shared.length >= MIN_SHARED_STEMS && (!best || shared.length > best.shared.length)) best = { i, sentence, shared };
    });
    if (!best) continue;
    const picks = [{ n: s.n, sentence: best.sentence, shared: best.shared }];
    const next = sentences[best.i + 1];
    if (next) picks.push({ n: s.n, sentence: next, shared: stems(next).filter((w) => q.has(w)) });
    return { answer: picks.map((p) => `${p.sentence} [${p.n}]`).join(' '), source: s.n, picks };
  }
  return { answer: DECLINE, source: null, picks: [] };
}

/** Read the question and the numbered sources out of an Ask Acme user message ("Sources: … Question: …"). */
export function parseAskAcmeMessage(text) {
  const question = String(text).match(/question\s*:\s*([\s\S]*)$/i)?.[1]?.trim() ?? String(text).trim();
  return { question, sources: parseSourcesBlock(text) };
}
