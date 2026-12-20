// BM25 keyword search (Okapi BM25), the classic ranking function behind
// many search engines. A document scores higher when it contains the query
// words often (with diminishing returns), when those words are rare across
// the collection, and when the document is not unusually long.
//
// score(D, Q) = Σ over query terms q of  IDF(q) · tf·(k1+1) / (tf + k1·(1 − b + b·|D|/avgdl))
// IDF(q) = ln( (N − n(q) + 0.5) / (n(q) + 0.5) + 1 )      (the "+1" form keeps IDF positive)
// tf = times q appears in D, |D| = words in D, avgdl = average words per document,
// N = number of documents, n(q) = documents containing q.

/** Lower-case words and numbers; keeps codes like "e1042" whole. */
export function tokenizeForSearch(text) {
  return String(text).toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

/** Very common English words that say little about a topic. Removing them keeps BM25 from matching on "the", "can" and "how". */
export const STOPWORDS = Object.freeze(
  new Set('a an and are as at be but by can do does for from get go had has have how i if in is it its me my not of on one or so that the their there this to was we what when where which who will with you your'.split(' ')),
);

/** Like tokenizeForSearch, but without stopwords (keeps codes, numbers and rare words). */
export function tokenizeNoStopwords(text) {
  return tokenizeForSearch(text).filter((w) => !STOPWORDS.has(w));
}

/**
 * @param {{ id: string, text: string }[]} docs
 * @param {{ k1?: number, b?: number, tokenize?: (s: string) => string[] }} [opts]
 */
export function createBM25(docs, { k1 = 1.2, b = 0.75, tokenize = tokenizeForSearch } = {}) {
  const tokenized = docs.map((d) => tokenize(d.text));
  const N = docs.length;
  const avgdl = tokenized.reduce((s, t) => s + t.length, 0) / Math.max(N, 1);
  const df = new Map();
  for (const terms of tokenized) for (const t of new Set(terms)) df.set(t, (df.get(t) ?? 0) + 1);

  const idf = (term) => {
    const n = df.get(term) ?? 0;
    return Math.log((N - n + 0.5) / (n + 0.5) + 1);
  };

  /**
   * Score one document, with a per-term breakdown.
   * @returns {{ score: number, terms: { term: string, tf: number, idf: number, contribution: number }[] }}
   */
  function explain(query, docIndex) {
    const terms = [...new Set(tokenize(query))];
    const docTerms = tokenized[docIndex];
    const len = docTerms.length;
    const parts = terms.map((term) => {
      const tf = docTerms.filter((t) => t === term).length;
      const i = idf(term);
      const contribution = tf === 0 ? 0 : (i * tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * len) / avgdl));
      return { term, tf, idf: i, contribution };
    });
    return { score: parts.reduce((s, p) => s + p.contribution, 0), terms: parts };
  }

  /** Top-k documents for a query (only documents with score > 0). */
  function search(query, k = 5) {
    return docs
      .map((d, i) => ({ id: d.id, score: explain(query, i).score }))
      .filter((r) => r.score > 0)
      .sort((x, y) => y.score - x.score || x.id.localeCompare(y.id))
      .slice(0, k);
  }

  return { search, explain, idf, avgdl, N, params: { k1, b } };
}
