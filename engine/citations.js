// Citations (Module 8): number the sources you give the model, ask it to
// mark every claim with [n], then CHECK the marks in code before showing the
// answer. The check here is deliberately simple and explainable:
//
//   invalid      the answer cites a number that was not one of the sources
//   uncited      a sentence with a factual claim has no citation at all
//   unsupported  no cited source passes the support test
//   supported    at least one cited source passes it
//
// Two support tests:
//   'overlap' (default)  the source contains all the sentence's numbers and at
//                        least half of its content words. Allows paraphrase, but
//                        can be fooled by a sentence that reuses a source's
//                        words while changing their meaning.
//   'quote'              the sentence appears word for word in the source.
//                        Hard to fool, but rejects every honest paraphrase.
//
// Real systems often use an entailment (NLI) model or a second LLM as the
// judge. No automatic check is perfect.

const STOP = new Set(
  'a an and are as at be but by can do does for from get go had has have how i if in is it its me my not of on one or so that the their there this to was we what when where which who will with you your per up any all than then them they these those our us into out also only may must should would could been being very more most such each other'.split(' '),
);

/** Short names used in visible citations, by document id. */
export const SHORT_TITLES = Object.freeze({
  handbook: 'Handbook',
  'salary-bands': 'Salary Bands',
  'trail-500-manual': 'Trail 500 Manual',
  'city-3-manual': 'City 3 Manual',
  'customer-faq': 'Customer FAQ',
  'security-policy': 'Security Policy',
  'support-tickets': 'Support Tickets',
});

/** The instruction the lessons use and the Mock LLM recognises. */
export const CITE_INSTRUCTION = 'Answer only from the numbered sources. After every sentence, cite the source it comes from as [n]. If the sources do not contain the answer, say so.';

/**
 * Number passages as sources [1], [2], …
 * @param {{ id: string, docId: string, page: number, heading?: string, text: string }[]} passages
 * @returns {{ n: number, id: string, label: string, text: string }[]}
 */
export function numberSources(passages) {
  return passages.map((p, i) => ({ n: i + 1, id: p.id, label: `${SHORT_TITLES[p.docId] ?? p.docId}, p. ${p.page}`, text: p.text }));
}

/** The "Sources:" block to put in the prompt. */
export function sourcesBlock(sources) {
  return ['Sources:', ...sources.map((s) => `[${s.n}] (${s.label}) ${s.text}`)].join('\n');
}

/** Read the numbered sources back out of a prompt (used by the Mock LLM). */
export function parseSourcesBlock(text) {
  const part = String(text).match(/Sources:\s*\n([\s\S]*?)(?:\n\s*\n|\n?Question:|$)/i)?.[1] ?? '';
  return [...part.matchAll(/^\[(\d+)\]\s*(?:\(([^)]*)\)\s*)?(.+)$/gm)].map((m) => ({ n: Number(m[1]), label: m[2] ?? '', text: m[3].trim() }));
}

/** Content words: lower-case words and numbers minus common words. */
export function contentWords(text) {
  return (String(text).toLowerCase().match(/[a-z0-9][a-z0-9,.'-]*[a-z0-9]|[a-z0-9]/g) ?? []).map((w) => w.replace(/[,.]$/, '')).filter((w) => !STOP.has(w));
}

/** Numbers as written ("1,200", "2-year" → "2", "4.5"). */
export function numbersIn(text) {
  return (String(text).match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => n.replace(/,$/, ''));
}

/**
 * Split an answer into sentences and the source numbers each cites.
 * Accepts [1], [1, 2] and [1][2].
 * @returns {{ sentence: string, cites: number[] }[]}
 */
export function parseCitedAnswer(answer) {
  const parts = String(answer)
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?](?:\s*\[[\d,\s]+\])*)\s+(?=[A-Z0-9"“])/);
  return parts
    .filter((p) => p.trim())
    .map((p) => {
      const cites = [...p.matchAll(/\[([\d,\s]+)\]/g)].flatMap((m) => m[1].split(',').map((x) => Number(x.trim()))).filter((n) => Number.isInteger(n));
      return { sentence: p.replace(/\s*\[[\d,\s]+\]/g, '').trim(), cites: [...new Set(cites)] };
    });
}

/**
 * Does one source support one sentence? All of the sentence's numbers must
 * appear in the source, and at least half of its content words.
 * @returns {{ supported: boolean, numbersFound: boolean, overlap: number }}
 */
export function supports(sentence, sourceText) {
  const src = String(sourceText).toLowerCase();
  const srcWords = new Set(contentWords(sourceText));
  const nums = numbersIn(sentence);
  const numbersFound = nums.every((n) => src.includes(n));
  const words = [...new Set(contentWords(sentence))];
  const overlap = words.length ? words.filter((w) => srcWords.has(w)).length / words.length : 0;
  return { supported: numbersFound && overlap >= 0.5, numbersFound, overlap };
}

const squash = (t) => String(t).toLowerCase().replace(/[^a-z0-9₹%]+/g, ' ').trim();

/** Does the source contain the sentence word for word (ignoring case and punctuation)? */
export function quotes(sentence, sourceText) {
  const s = squash(sentence);
  return { supported: s.length > 0 && ` ${squash(sourceText)} `.includes(` ${s} `), numbersFound: true, overlap: 1 };
}

/**
 * Check every sentence of a cited answer against the sources.
 * @param {string} answer
 * @param {{ n: number, text: string }[]} sources
 * @param {{ mode?: 'overlap' | 'quote' }} [opts]
 */
export function verifyCitations(answer, sources, { mode = 'overlap' } = {}) {
  const test = mode === 'quote' ? quotes : supports;
  const byN = new Map(sources.map((s) => [s.n, s]));
  const sentences = parseCitedAnswer(answer).map(({ sentence, cites }) => {
    const hasClaim = contentWords(sentence).length >= 2 || numbersIn(sentence).length > 0;
    if (cites.length === 0) return { sentence, cites, status: hasClaim ? 'uncited' : 'no-claim', reason: hasClaim ? 'states a fact but cites nothing' : 'no factual claim' };
    const missing = cites.filter((n) => !byN.has(n));
    if (missing.length) return { sentence, cites, status: 'invalid', reason: `cites [${missing.join(', ')}], which is not one of the ${sources.length} sources` };
    const checks = cites.map((n) => ({ n, ...test(sentence, byN.get(n).text) }));
    const ok = checks.find((c) => c.supported);
    if (ok) return { sentence, cites, status: 'supported', reason: mode === 'quote' ? `[${ok.n}] contains it word for word` : `[${ok.n}] contains its numbers and ${Math.round(ok.overlap * 100)}% of its content words` };
    if (mode === 'quote') return { sentence, cites, status: 'unsupported', reason: `no cited source contains it word for word` };
    const best = checks.sort((a, b) => b.overlap - a.overlap)[0];
    return { sentence, cites, status: 'unsupported', reason: best.numbersFound ? `[${best.n}] shares only ${Math.round(best.overlap * 100)}% of its content words` : `a number in the sentence does not appear in [${best.n}]` };
  });
  const count = (s) => sentences.filter((x) => x.status === s).length;
  return { sentences, supported: count('supported'), unsupported: count('unsupported'), invalid: count('invalid'), uncited: count('uncited'), ok: sentences.every((x) => x.status === 'supported' || x.status === 'no-claim') };
}

/** Replace [n] markers with readable labels, e.g. "[Handbook, p. 14]". Unknown numbers are left as they are. */
export function renderCitations(answer, sources) {
  const byN = new Map(sources.map((s) => [s.n, s]));
  return String(answer).replace(/\[([\d,\s]+)\]/g, (whole, inner) => {
    const ns = inner.split(',').map((x) => Number(x.trim()));
    if (!ns.every((n) => byN.has(n))) return whole;
    return `[${ns.map((n) => byN.get(n).label).join('; ')}]`;
  });
}

/**
 * The simulated model's cited answer: for each source, the sentence sharing
 * the most content words with the question (at least 2); keep the best two,
 * in source order, each followed by its [n].
 * @param {string} question
 * @param {{ n: number, text: string }[]} sources
 */
export function draftCitedAnswer(question, sources) {
  const q = new Set(contentWords(question));
  const picks = [];
  for (const s of sources) {
    let best = null;
    for (const sentence of s.text.split(/(?<=[.!?])\s+(?=[A-Z0-9])/)) {
      const overlap = new Set(contentWords(sentence).filter((w) => q.has(w))).size;
      if (overlap >= 2 && (!best || overlap > best.overlap)) best = { n: s.n, sentence, overlap };
    }
    if (best) picks.push(best);
  }
  const top = picks
    .sort((a, b) => b.overlap - a.overlap || a.n - b.n)
    .slice(0, 2)
    .sort((a, b) => a.n - b.n);
  if (top.length === 0) return 'The sources do not contain the answer to this question.';
  return top.map((p) => `${p.sentence} [${p.n}]`).join(' ');
}
