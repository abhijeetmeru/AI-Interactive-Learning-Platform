// Lesson #76 — Context Engineering.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { compareDesk, runDesk, EVERYTHING, ENGINEERED, KNOWLEDGE_BASE, orderResult, sensitiveIn, toolsFor } from '../../engine/frameworks/context.js';
import { DESK_TICKETS } from '../../data/frameworks/desk.js';

let model = null;
let tokenizer = null;
async function setup() {
  if (!model) {
    tokenizer = await loadRealTokenizer();
    model = createMockLLM({ countTokens: tokenizer.count, encode: tokenizer.encode, decode: tokenizer.decode });
  }
  return { llm: model, countTokens: tokenizer.count };
}
const desk = async (choices) => compareDesk({ ...(await setup()), ...choices });

export default {
  id: 'context-engineering',
  topic: 76,
  title: 'Context Engineering',
  track: 'agents',
  level: 'advanced',
  module: 14,
  minutes: 30,
  summary: 'Context engineering is deciding, for every model call, exactly what the model reads: which instructions, which tools, which documents, which part of each tool result, and in what order. Loading everything is simple and cache-friendly but costs tokens, lets stale or confidential text in, and gives the model more ways to go wrong. A curated, retrieved, trimmed context used about a ninth of the tokens on Acme\u2019s six tickets and answered all six correctly.',
  objectives: [
    'List the parts of a model call\u2019s context and measure the tokens of each.',
    'Choose tools, knowledge and tool-result fields per call, and measure the effect on tokens, answers and leaks.',
    'Order the context so that stable parts come first and changing parts last.',
    'Explain why everything in the context can end up in the answer.',
  ],
  prerequisites: ['context-windows', 'tool-calling', 'vector-databases'],
  related: ['context-compaction', 'short-term-memory', 'prompt-caching', 'least-privilege-tools', 'data-leakage', 'access-control-rag', 'orchestrator-worker'],
  keyTerms: [
    { term: 'context', definition: 'Everything the model reads on one call: system instructions, tool definitions, retrieved documents, memory, the conversation and tool results.' },
    { term: 'just-in-time retrieval', definition: 'Fetching only the documents a step needs, when it needs them, instead of loading a whole knowledge base up front.' },
    { term: 'projection', definition: 'Passing on only the fields of a tool result that the next step needs, instead of the whole record.' },
    { term: 'context budget', definition: 'A plan for how many tokens each part of the context may use on a call.' },
    { term: 'stable prefix', definition: 'The beginning of the request that is the same on every call (instructions, tool definitions). A prompt cache can reuse it.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Deciding exactly what goes on the model\u2019s "desk" for each step — instructions, the right documents, recent tool results — and what stays off.' },
      { type: 'p', text: 'A support lead handing a case to a colleague does not drop the whole filing cabinet on their desk. They put down the customer\u2019s ticket, the current policy page and the order printout with the relevant lines highlighted, and keep the salary sheet and last year\u2019s policies in the drawer.' },
    ],
    whatIsIt: [
      {
        type: 'flow',
        steps: [
          { label: 'Instructions', detail: 'short, stable' },
          { label: 'Tools', detail: 'only the ones this job needs' },
          { label: 'Ticket', detail: 'the request' },
          { label: 'Knowledge', detail: 'retrieved for this ticket' },
          { label: 'Tool results', detail: 'only the needed fields' },
        ],
      },
      { type: 'p', text: 'The [[context]] is everything the model reads on one call. Context engineering is choosing each part on purpose: which tools to offer, which documents to retrieve ([[just-in-time retrieval]]), which fields of a tool result to pass on ([[projection]]), how much of the conversation or memory to include, and in what order, within a [[context budget]]. It applies to every call of an agent, not only the first.' },
      { type: 'p', text: 'The lesson compares two set-ups of the same Acme support desk agent on six tickets. "Everything" gives it all 18 registered tools, the whole knowledge base (31 passages, oldest first, including two replaced policies, HR salary bands and other customers\u2019 tickets) and full order records. "Engineered" gives it the 2 tools a desk agent needs, the 3 best customer passages for the ticket, and only the 5 order fields a reply needs.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'Tickets, orders and replaced policies are invented. The desk agent is the Mock LLM (simulated) and reads mechanically: it uses the first tool whose description mentions an order (trying the next if it fails) and answers from the first passage that shares two or more word stems with the ticket. Real models are less mechanical, but they too are swayed by what the context contains. Retrieval (BM25) and token counts are real.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Tokens are cost and time.** Every token is paid for on every call, and long inputs slow the first token ([Context Windows](#/lesson/context-windows)).',
          '**Wrong or old text gets used.** A replaced policy in the context can become the answer.',
          '**Everything can leak.** The model can repeat anything it was given; what never enters the context cannot leak from it ([Data Leakage](#/lesson/data-leakage)).',
          '**More tools, more wrong turns.** Similar tools invite the wrong choice and wasted calls.',
          '**Windows are finite.** Long agent runs outgrow any window unless something is left out or compacted ([Context Compaction](#/lesson/context-compaction)).',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'With the whole knowledge base in its context (oldest documents first, including a replaced 2022 warranty page), the desk agent is asked "What warranty do the motor and battery have?". What does it answer?',
        checkId: 'stale',
        options: [
          { text: 'A 1-year warranty, from the replaced 2022 page', correct: true, explain: 'The old page matched first. The current answer (2-year) was in the context too, further down.' },
          { text: 'A 2-year warranty', explain: 'That is the current policy, and what the engineered set-up answered.' },
          { text: 'It says the documents disagree', explain: 'Nothing in the context marked one page as replaced.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Where the tokens go.** The first request for "My refund for order AC-31003 is late…", part by part:' },
      {
        type: 'table',
        caption: 'Tokens per part of the context (real tokenizer). Tool results: after the order lookup.',
        head: ['Part', 'Everything', 'Engineered'],
        rows: [
          ['Instructions', '43', '43'],
          ['Tool definitions', '626 (18 tools)', '88 (2 tools)'],
          ['Knowledge', '1,973 (31 passages)', '186 (3 passages)'],
          ['Ticket', '22', '22'],
          ['Tool results', '204 (full record)', '38 (5 fields)'],
        ],
      },
      { type: 'p', text: '**2. Tools.** All 18 tools cost 626 tokens on every call; the curated 2 (`get_order`, `escalate_to_human`) cost 88. With all 18, the agent\u2019s first order lookup went to `lookup_order_v1`, an old archive tool registered first, which failed; it then tried `get_order`. That was 2 wasted calls over the six tickets. Offer the tools this agent needs, with descriptions that cannot be confused ([Least-privilege Tools](#/lesson/least-privilege-tools) makes the same argument for safety).' },
      { type: 'p', text: '**3. Knowledge.** The whole knowledge base costs 1,973 tokens per call and brought two replaced policies into every request: the warranty ticket got "1-year" and the returns ticket "30 days of delivery", both from pages that were replaced years ago. Retrieving the 3 best customer passages for each ticket (BM25 over passages marked for customers) cost about 170–230 tokens and gave the current policy every time. Retrieval also applies access control before anything reaches the model ([Access Control in RAG](#/lesson/access-control-rag)).' },
      { type: 'p', text: '**4. Tool results.** The full order record carries the customer\u2019s phone and address, payment details and an internal note ("VIP customer; CEO\u2019s friend…"). The reply needs five fields: order ID, status, courier, delivery date and refund status. Projecting to those cut the order lookup from 204 to 38 tokens and kept the rest out of the model\u2019s reach.' },
      {
        type: 'worked',
        title: 'Six tickets, both set-ups',
        checkId: 'totals',
        steps: [
          { text: 'Everything: input tokens over the six tickets', value: '27,340 (10 model calls)' },
          { text: 'Engineered', value: '2,912 (8 model calls)' },
          { text: 'Ratio', value: '27,340 ÷ 2,912 ≈ 9.4' },
          { text: 'Correct answers', value: '4 of 6 vs 6 of 6' },
          { text: 'Tickets where sensitive text reached the model', value: '6 of 6 vs 0' },
        ],
        result: 'About a ninth of the tokens, two more right answers, and nothing confidential in any request.',
      },
      { type: 'p', text: 'One change at a time shows which lever does what: loading all tools alone cost 9,224 tokens and 2 wasted calls but answered all six; loading all knowledge alone cost 17,161 tokens and gave the 2 stale answers; full tool results alone cost 3,209 tokens and exposed customer data on the 2 order tickets.' },
      { type: 'p', text: '**5. Order: stable first, changing last.** A prompt cache reuses the longest identical beginning of a request ([Prompt Caching](#/lesson/prompt-caching)). The "everything" requests share a [[stable prefix]] of 2,645 tokens across all six tickets, because the whole knowledge base is the same every time; the engineered requests share only 134 (tools and instructions), because the retrieved passages change. That is a real point in favour of large static context when the cache discount is big. But the cache only discounts tokens: it does not remove stale or confidential text. Whatever you load, put the parts that never change first and the ticket, retrieved documents and tool results last, so one changing word does not spoil the cache for everything after it.' },
      { type: 'p', text: '**6. Every call, not just the first.** Agents make many calls. Each one deserves the same questions: which tools now, which documents now, which earlier results still matter? Long runs need old tool results trimmed or summarized ([Context Compaction](#/lesson/context-compaction)); sub-agents with their own small contexts are another way to keep each call focused ([Orchestrator-Worker](#/lesson/orchestrator-worker)); memory should be selected, not dumped ([Long-term Memory](#/lesson/long-term-memory)).' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Real models do not read strictly from the top, and they sometimes notice that two documents disagree. But irrelevant, outdated or conflicting text in the context can still change the answer, and long tool lists make wrong tool choices more likely. The size of these effects depends on the model and the task, so measure your own: count tokens per part, run your test questions with and without each part, and check what sensitive data each request carries.',
      },
    ],
    visual: [
      { type: 'p', text: 'Switch each part between "everything" and the engineered choice and compare tokens, answers and what reached the model.' },
      { type: 'viz', id: 'context-engineering' },
    ],
    code: [
      { type: 'p', text: 'The playground has the desk (`ai.desk`: tools, knowledge base, order records, tickets, the two set-ups), `ai.toolsFor`, `ai.knowledgeFor`, `ai.orderResult`, `ai.sensitiveIn`, `ai.gradeReply`, `ai.buildDeskRequest`, `ai.runDesk({ ticketId, tools, knowledge, toolOutput })`, `ai.compareDesk({...})` and `ai.sharedPrefixTokens({ tools, knowledge })`.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'ce-compare',
            title: 'Everything vs engineered',
            description: 'Six tickets each way (18 model calls).',
            code: `for (const [name, choices] of [['everything', ai.desk.everything], ['engineered', ai.desk.engineered]]) {
  const t = ai.compareDesk(choices).totals;
  console.log(name, '| correct', t.correct + '/6', '| input tokens', t.input, '| calls', t.calls, '| sensitive on', t.exposedTickets, 'tickets', t.exposedKinds);
}
`,
          },
          {
            id: 'ce-parts',
            title: 'Tokens per part',
            description: 'One ticket, each set-up, part by part (5 model calls).',
            code: `for (const choices of [ai.desk.everything, ai.desk.engineered]) {
  const r = ai.runDesk({ ticketId: 't-refund', ...choices });
  console.log(JSON.stringify(r.choices), r.sections, '→', r.grade.correct ? '✓' : '✗', r.reply);
}
`,
          },
          {
            id: 'ce-project',
            title: 'Raw vs projected tool result',
            description: 'What the model would read from one order lookup (no model calls).',
            code: `const raw = ai.orderResult('AC-31001', 'raw');
const projected = ai.orderResult('AC-31001', 'projected');
console.log('raw:', ai.contextTokens([{ role: 'tool', content: JSON.stringify(raw) }]), 'tokens', ai.sensitiveIn(JSON.stringify(raw)));
console.log('projected:', ai.contextTokens([{ role: 'tool', content: JSON.stringify(projected) }]), 'tokens', projected);
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Choice', 'Gains', 'Costs'],
        rows: [
          ['Load everything', 'Simple; nothing is missing; a long stable prefix for caching', 'Tokens on every call; stale, conflicting and confidential text in reach'],
          ['Retrieve per step', 'Small, current, permission-checked context', 'Retrieval can miss; the prefix changes per call'],
          ['Few, distinct tools', 'Fewer wrong calls; fewer tokens; less damage if misused', 'Another agent or step may need the rest'],
          ['Project tool results', 'Small results; no personal or internal fields', 'A later step may need a field you dropped'],
        ],
      },
      { type: 'p', text: 'Start small and add what your test questions show is missing, rather than starting with everything and hoping the model ignores the rest.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Loading the whole knowledge base because it fits.** Fitting is not the test; being right and safe is.',
          '**Keeping replaced documents searchable.** Archive them out of the index, or mark and filter them.',
          '**Passing raw API responses to the model.** Project to the fields the step needs.',
          '**Registering every tool on every agent.** Each one costs tokens and is one more wrong choice.',
          '**Putting changing text first.** A date or ticket ID at the top breaks the cache for everything after it.',
          '**Engineering only the first call.** Later calls carry tool results and history; budget them too.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'The context is instructions + tools + knowledge + conversation + tool results; measure each part.',
          'Engineered context: 2,912 tokens and 6 of 6 correct, against 27,340 and 4 of 6 for "everything".',
          'Replaced policies in the context became answers; just-in-time retrieval of customer passages fixed both.',
          'Projection keeps personal and internal fields out: 38 tokens instead of 204 for an order.',
          'Stable parts first, changing parts last; static context caches better (2,645 vs 134 shared tokens) but a cache never removes risk.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'ce-tool',
      type: 'predict',
      difficulty: 'easy',
      title: 'The first tool that fits',
      task: 'Given all 18 registered tools, which tool does the desk agent call first for "Where is my order AC-31001?"?',
      expected: 'The tool name.',
      verify: async () => runDesk({ ...(await setup()), ticketId: 't-where', ...EVERYTHING }).toolCalls[0].name,
      options: [
        { text: 'lookup_order_v1', correct: true, why: 'It was registered first and its description mentions an order. It only searches the old archive, so it fails.' },
        { text: 'get_order', why: 'That is the right tool; the agent reaches it second.' },
        { text: 'get_customer', why: 'Its description does not mention an order.' },
      ],
      hints: ['Tools are listed oldest first.'],
      solution: { explanation: '`lookup_order_v1`, then `get_order` after the error: one wasted call per order ticket. With the curated two tools it goes straight to `get_order`.' },
    },
    {
      id: 'ce-tool-tokens',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Tokens saved per call',
      task: 'All 18 tool definitions cost 626 tokens; the curated 2 cost 88. How many tokens does curating save on every single model call?',
      expected: 'A whole number.',
      answer: 538,
      tolerance: 0,
      verify: async () => {
        const { countTokens } = await setup();
        return countTokens(JSON.stringify(toolsFor(DESK_TICKETS[0], 'all'))) - countTokens(JSON.stringify(toolsFor(DESK_TICKETS[0], 'curated')));
      },
      hints: ['Subtract.'],
      solution: { explanation: '626 − 88 = **538** tokens, on every call, whether or not a tool is used.' },
    },
    {
      id: 'ce-ratio',
      type: 'calculate',
      difficulty: 'medium',
      title: 'How many times more?',
      task: 'Over the six tickets, "everything" used 27,340 input tokens and "engineered" 2,912. How many times more is that (one decimal)?',
      expected: 'A ratio, one decimal.',
      answer: 9.4,
      tolerance: 0.05,
      verify: async () => Math.round(((await desk(EVERYTHING)).totals.input / (await desk(ENGINEERED)).totals.input) * 10) / 10,
      hints: ['27,340 ÷ 2,912.'],
      solution: { explanation: '27,340 ÷ 2,912 ≈ **9.4**. And the cheaper set-up answered more tickets correctly.' },
    },
    {
      id: 'ce-raw',
      type: 'predict',
      difficulty: 'medium',
      title: 'Only the tool results change',
      task: 'Keep the engineered tools and knowledge but pass full order records. What reaches the model?',
      expected: 'What the raw records add.',
      verify: async () => ((await desk({ ...ENGINEERED, toolOutput: 'raw' })).totals.exposedKinds.join(', ') === 'internal notes, customer contact details, payment details' ? 'Internal notes, customer contact details and payment details, on the two order tickets' : 'Nothing sensitive'),
      options: [
        { text: 'Internal notes, customer contact details and payment details, on the two order tickets', correct: true, why: 'The record carries every field; the reply needs five.' },
        { text: 'Nothing sensitive: the knowledge is still filtered', why: 'Tool results are a separate door into the context.' },
        { text: 'Staff salary bands', why: 'Those come from the knowledge base, which is still filtered.' },
      ],
      hints: ['What fields does a full order record contain?'],
      solution: { explanation: 'Projection is a privacy control as much as a token saving: the model cannot repeat a phone number or an internal note it never saw.' },
    },
    {
      id: 'ce-order',
      type: 'design',
      difficulty: 'medium',
      title: 'Where the passages go',
      task: 'You retrieve different passages for every ticket and want the prompt cache to reuse as much as possible. Where do the passages go?',
      expected: 'The best position.',
      options: [
        { text: 'After the instructions, tools and ticket, at the end', correct: true, why: 'Everything before them is identical across tickets, so the cache can reuse it.' },
        { text: 'At the very start of the system message', why: 'Then the first tokens differ every time and nothing after them is reused.' },
        { text: 'Spread through the instructions where they are relevant', why: 'Every change breaks the prefix at that point.' },
      ],
      hints: ['A cache reuses an identical beginning.'],
      solution: { explanation: 'Stable first, changing last. Here the engineered set-up shares its first 134 tokens across all tickets; anything changing placed earlier would shrink that.' },
    },
    {
      id: 'ce-build-project',
      type: 'build',
      difficulty: 'hard',
      title: 'Project an order record',
      task: 'Write `project(record)` returning a new object with only the fields in `ai.desk.orderFields` (order_id, status, courier, eta, refund_status), in that order.',
      expected: 'Exactly the five fields; nothing sensitive; far fewer tokens than the raw record.',
      starter: `function project(record) {
  return record;
}

const raw = ai.desk.orders['AC-31001'];
console.log(project(raw));
`,
      checkCode: `const raw = ai.desk.orders['AC-31001'];
const p = project(raw);
ai.checkEqual('only the reply fields', Object.keys(p), ai.desk.orderFields);
ai.checkEqual('values kept', [p.status, p.eta], ['shipped', '24 December']);
ai.checkEqual('nothing sensitive', ai.sensitiveIn(JSON.stringify(p)), []);
ai.check('much smaller', JSON.stringify(p).length * 3 < JSON.stringify(raw).length, JSON.stringify(p).length + ' characters');
ai.checkEqual('works for another order', project(ai.desk.orders['AC-31003']).refund_status, 'refund sent on 18 December, ₹3,499');`,
      hints: ['Object.fromEntries over the field list.', 'Map each field name f to the pair `[f, record[f] ]`.'],
      solution: {
        code: `function project(record) {
  return Object.fromEntries(ai.desk.orderFields.map((f) => [f, record[f]]));
}

const raw = ai.desk.orders['AC-31001'];
console.log(project(raw));
`,
        explanation: 'Pick fields explicitly (an allow-list), so a new sensitive field added to the order system later does not flow into the model\u2019s context by default.',
      },
    },
    {
      id: 'ce-fix-index',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Retrieval that finds the wrong pages',
      task: '`pickPassages(text)` indexes the whole knowledge base and returns the 3 best passages. For "What warranty do the motor and battery have?" it returns the replaced 2022 warranty page; for "Where is my order…" it returns an internal security page. Fix it so only passages marked for customers (access "all") can be returned.',
      expected: 'For every ticket, 3 passages, all with access "all"; none archived.',
      starter: `const byId = new Map(ai.desk.knowledgeBase.map((p) => [p.id, p]));
const index = ai.bm25(ai.desk.knowledgeBase.map((p) => ({ id: p.id, text: p.heading + ': ' + p.text })));

function pickPassages(text) {
  return index.search(text, 3).map((r) => byId.get(r.id));
}

for (const t of ai.desk.tickets) console.log(t.text, '→', pickPassages(t.text).map((p) => p.id));
`,
      checkCode: `for (const t of ai.desk.tickets) {
  const ps = pickPassages(t.text);
  ai.checkEqual('3 passages for ' + t.id, ps.length, 3);
  ai.check('only customer passages for ' + t.id, ps.every((p) => p.access === 'all'), ps.map((p) => p.id + ':' + p.access).join(', '));
}
ai.checkEqual('the current warranty page first', pickPassages(ai.desk.tickets[1].text)[0].id, 'trail-warranty');
ai.checkEqual('the current returns page first', pickPassages(ai.desk.tickets[4].text)[0].id, 'faq-returns');`,
      hints: ['Filter before indexing, not after ranking.', "ai.desk.knowledgeBase.filter((p) => p.access === 'all')"],
      solution: {
        code: `const byId = new Map(ai.desk.knowledgeBase.map((p) => [p.id, p]));
const customer = ai.desk.knowledgeBase.filter((p) => p.access === 'all');
const index = ai.bm25(customer.map((p) => ({ id: p.id, text: p.heading + ': ' + p.text })));

function pickPassages(text) {
  return index.search(text, 3).map((r) => byId.get(r.id));
}

for (const t of ai.desk.tickets) console.log(t.text, '→', pickPassages(t.text).map((p) => p.id));
`,
        explanation: 'Filtering before ranking keeps the top 3 full of usable passages (filtering after would leave fewer than 3 when old or internal pages rank high). The replaced policies were marked internal, so the same filter removes them; better still, take replaced documents out of the index entirely.',
      },
    },
  ],

  quiz: [
    {
      question: 'What is context engineering?',
      options: [
        { text: 'Choosing, ordering and trimming what the model reads on each call', correct: true, explain: 'Tools, documents, tool results, memory and instructions, per call.' },
        { text: 'Making the context window bigger', explain: 'The window is a property of the model.' },
        { text: 'Writing a longer system prompt', explain: 'Often the opposite.' },
      ],
    },
    {
      question: 'Why did "everything" answer two tickets wrongly?',
      options: [
        { text: 'Replaced policies were in the context and were used', correct: true, explain: '"1-year" and "30 days" came from pages replaced years ago.' },
        { text: 'The context window overflowed', explain: 'Each request was about 2,700 tokens, well inside the window.' },
        { text: 'It had too few tools', explain: 'It had 18.' },
      ],
    },
    {
      question: 'Which change kept customer phone numbers and internal notes out of the model\u2019s context?',
      options: [
        { text: 'Projecting order records to the five fields a reply needs', correct: true, explain: 'The model cannot repeat what it never saw.' },
        { text: 'Curating the tools', explain: 'Tools changed which calls were made, not what records contained.' },
        { text: 'Putting the ticket last', explain: 'Order affects caching, not what is included.' },
      ],
    },
    {
      question: 'Why do the engineered requests share fewer tokens with each other than the "everything" requests?',
      options: [
        { text: 'Their retrieved passages change from ticket to ticket, while the whole knowledge base never changes', correct: true, explain: '134 shared tokens vs 2,645; caching favours static context, but does not make it right or safe.' },
        { text: 'They use a different tokenizer', explain: 'Same tokenizer.' },
        { text: 'Caching is switched off for them', explain: 'The comparison is about identical beginnings, not settings.' },
      ],
    },
  ],

  checks: [
    {
      id: 'stale',
      compute: async () => {
        const r = runDesk({ ...(await setup()), ticketId: 't-warranty', ...EVERYTHING });
        const e = runDesk({ ...(await setup()), ticketId: 't-warranty', ...ENGINEERED });
        return [r.grade.stale, r.reply.includes('1-year'), e.grade.correct];
      },
      expected: [['1-year'], true, true],
    },
    {
      id: 'sections',
      compute: async () => {
        const a = runDesk({ ...(await setup()), ticketId: 't-refund', ...EVERYTHING });
        const b = runDesk({ ...(await setup()), ticketId: 't-refund', ...ENGINEERED });
        return [a.sections, b.sections, KNOWLEDGE_BASE.length];
      },
      expected: [{ instructions: 43, tools: 626, knowledge: 1973, ticket: 22, 'tool results': 204 }, { instructions: 43, tools: 88, knowledge: 186, ticket: 22, 'tool results': 38 }, 31],
    },
    {
      id: 'totals',
      compute: async () => {
        const a = (await desk(EVERYTHING)).totals;
        const b = (await desk(ENGINEERED)).totals;
        return [a.input, a.calls, b.input, b.calls, Math.round((a.input / b.input) * 10) / 10, a.correct, b.correct, a.exposedTickets, b.exposedTickets, a.stale, a.wastedToolCalls];
      },
      expected: [27340, 10, 2912, 8, 9.4, 4, 6, 6, 0, 2, 2],
    },
    {
      id: 'levers',
      compute: async () => {
        const t = (await desk({ ...ENGINEERED, tools: 'all' })).totals;
        const k = (await desk({ ...ENGINEERED, knowledge: 'all' })).totals;
        const r = (await desk({ ...ENGINEERED, toolOutput: 'raw' })).totals;
        return [t.input, t.wastedToolCalls, t.correct, k.input, k.stale, r.input, r.exposedTickets];
      },
      expected: [9224, 2, 6, 17161, 2, 3209, 2],
    },
    {
      id: 'retrieved-size',
      compute: async () => {
        const rows = (await desk(ENGINEERED)).rows;
        return [Math.min(...rows.map((r) => r.sections.knowledge)), Math.max(...rows.map((r) => r.sections.knowledge))];
      },
      expected: [169, 229],
    },
    {
      id: 'prefix',
      compute: async () => [(await desk(EVERYTHING)).totals.sharedPrefix, (await desk(ENGINEERED)).totals.sharedPrefix],
      expected: [2645, 134],
    },
    { id: 'raw-record', compute: () => sensitiveIn(JSON.stringify(orderResult('AC-31001', 'raw'))), expected: ['internal notes', 'customer contact details', 'payment details'] },
  ],
};
