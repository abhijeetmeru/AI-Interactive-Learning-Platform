// Code Playground page: the sandboxed editor with all predefined examples and
// a reference of the `ai` helper library.

import { h, replaceChildren } from '../dom.js';
import { pageHeader, asideBlock } from '../components.js';
import { mountPlayground } from '../playground-widget.js';
import { PLAYGROUND_EXAMPLES } from '../../playground/examples.js';

const API = [
  ['ai.chat({ messages, tools?, temperature?, top_p?, seed?, max_tokens? })', 'Mock LLM chat request → response'],
  ['ai.stream({ … })', 'async iterator of { type: "delta" | "tool_call" | "done" }'],
  ['ai.toMessage(response)', 'assistant message to append to messages'],
  ['ai.runAgent({ messages, tools, executors, maxSteps })', 'agent loop with a stop condition'],
  ['ai.tokenize(text) / ai.countTokens(text)', 'real o200k_base tokens'],
  ['ai.embed(text) / ai.similarity(a, b)', 'precomputed embeddings'],
  ['ai.cosineSimilarity(a, b), ai.dot, ai.norm', 'vector maths'],
  ['ai.nearest(query, { k, filter })', 'nearest Acme passages'],
  ['ai.passages, ai.documents.text(id)', 'the Acme Cycles corpus'],
  ['ai.bm25(docs?).search(q, k)', 'keyword search'],
  ['ai.createVectorStore()', 'in-memory vector store'],
  ['ai.chunk.fixed / sentences / headings', 'chunking'],
  ['ai.metrics.recallAtK, mrr, ndcgAtK …', 'retrieval metrics'],
  ['ai.evaluate(cases, fn)', 'run test cases, get a score'],
  ['ai.parseAndValidate(text, schema)', 'parse JSON and check it against a schema'],
  ['ai.cost(usage, prices)', 'cost at prices you provide'],
];

export function render(route) {
  const host = h('div', { class: 'pg-host' }, h('p', { class: 'muted' }, 'Loading editor…'));
  let widget = null;
  mountPlayground(host, {
    examples: PLAYGROUND_EXAMPLES,
    scope: 'playground',
    initialId: route.query.example,
    onExampleChange: (id) => history.replaceState(null, '', `#/code-playground?example=${id}`),
  })
    .then((w) => (widget = w))
    .catch((err) => {
      console.error(err);
      replaceChildren(host, h('p', { class: 'field-error' }, `The playground failed to load: ${err.message}`));
    });

  return {
    title: 'Code Playground',
    main: h(
      'div',
      { class: 'page page-wide' },
      pageHeader({
        eyebrow: 'Build & practice',
        title: 'Code Playground',
        lead: 'Write JavaScript against a deterministic Mock LLM, a real tokenizer and precomputed embeddings. Your code runs in an isolated sandbox with no network access.',
      }),
      host,
    ),
    destroy: () => widget?.destroy(),
    aside: [
      asideBlock(
        'The ai helper library',
        h(
          'ul',
          { class: 'api-list' },
          API.map(([sig, what]) => h('li', {}, h('code', {}, sig), h('span', { class: 'muted' }, what))),
        ),
      ),
      asideBlock(
        'Safety limits',
        h(
          'ul',
          { class: 'aside-bullets' },
          h('li', {}, 'A run stops if it shows no sign of life for 6 seconds, or after 30 seconds in total.'),
          h('li', {}, 'At most 50 model calls per run.'),
          h('li', {}, 'runAgent stops after at most 25 steps.'),
          h('li', {}, 'No network: fetch() is blocked.'),
        ),
      ),
    ],
  };
}
