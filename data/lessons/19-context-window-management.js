// Lesson #117 — Context Window Management.

import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { buildChat, packContext, simulateChat, compareStrategies, estimateErrors, edgeOrder, ESTIMATE_SAMPLES, WINDOW, RESERVE_OUTPUT, FACTS } from '../../engine/production/context-window.js';

const pct = (x) => Math.round(x * 1000) / 10;
const r2 = (x) => Math.round(x * 100) / 100;
const setup = async () => {
  const tk = await loadRealTokenizer();
  const count = (t) => tk.count(t);
  return { count, chat: buildChat(count) };
};
const runs = async () => {
  const { count, chat } = await setup();
  return Object.fromEntries(compareStrategies(chat, count).map((r) => [r.strategy, r]));
};
const factShare = (run, id) => {
  const v = run.rows.map((r) => r.facts[id]).filter((x) => x !== undefined);
  return [v.filter(Boolean).length, v.length];
};

export default {
  id: 'context-window-management',
  topic: 117,
  title: 'Context Window Management',
  track: 'system-design',
  level: 'advanced',
  module: 19,
  minutes: 30,
  summary: 'Every request has to fit the model\u2019s context window, with room left for the answer, and a long support chat keeps growing. This lesson replays a 30-turn Acme chat (with an order-tool result each turn and two help pages) against an 8,192-token window with 1,024 tokens kept for the answer. Sending everything failed from turn 23. Trimming from the front fitted but threw away the system prompt for the last 8 turns. Keeping only the last 6 messages kept 11.5% of the customer\u2019s early facts. A budget that always keeps the rules, the new message and a pinned fact summary, then fills the rest newest first, fitted every turn and kept every fact. Counting with "characters \u00f7 4" was off by up to 2\u00d7.',
  objectives: [
    'Compute the input budget (window minus the reserved answer) and pack a request into it in priority order.',
    'Explain why trimming from the front and keeping the last N messages each fail, and measure what is lost.',
    'Count tokens with the real tokenizer, and place the most important context where models use it best.',
  ],
  prerequisites: ['context-windows', 'short-term-memory'],
  related: ['context-engineering', 'context-compaction', 'token-budgets', 'tokenization', 'model-routing'],
  keyTerms: [
    { term: 'input budget', definition: 'The tokens a request may use: the context window minus the tokens reserved for the answer.' },
    { term: 'output reserve', definition: 'Tokens kept free for the model\u2019s answer; the answer\u2019s maximum length counts against the window too.' },
    { term: 'pinned facts', definition: 'A short summary of facts the conversation depends on, always sent, so they survive when old messages are dropped.' },
    { term: 'packing order', definition: 'The order in which parts are added to a request until the budget is full: most important first.' },
    { term: 'token estimate', definition: 'A guess at a text\u2019s token count without the tokenizer, such as characters \u00f7 4.' },
  ],
  checked: [
    { subject: 'Claude API token counting: a count_tokens endpoint takes the same inputs as a message (system, tools, images, PDFs); the count is an estimate that may differ by a small amount; free to use with its own requests-per-minute limit, separate from message limits; tokenizers differ between models, so count with the model you will use', version: 'platform.claude.com/docs/en/build-with-claude/token-counting', date: '2026-12-21', source: 'platform.claude.com/docs/en/build-with-claude/token-counting.md' },
    { subject: '"Lost in the Middle: How Language Models Use Long Contexts": performance is often highest when relevant information is at the beginning or end of the input, and drops when it is in the middle', version: 'arXiv 2307.03172 v3, 20 November 2023 (TACL)', date: '2026-12-21', source: 'arxiv.org/abs/2307.03172 (stored copy)' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'A request must fit the model\u2019s window with room for the answer, so you choose what goes in, most important first.' },
      { type: 'p', text: 'Packing a cabin bag for a weight limit: passport and medicines first, then today\u2019s clothes, then whatever still fits. You do not empty the bag from the top until it closes, because the passport went in first.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'Module 1 introduced the [Context Window](#/lesson/context-windows) and Module 9 compared ways to keep chat history ([Short-term Memory](#/lesson/short-term-memory)). In production the request also holds the system prompt, tool results and retrieved pages, all growing at different speeds, and the rule for packing them runs on every call.' },
      { type: 'p', text: 'The [[input budget]] is the window minus an [[output reserve]] for the answer. Then the request is filled in a [[packing order]], and anything that does not fit is left out on purpose rather than by accident.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The simulation: a 30-turn chat with one Acme customer, with real token counts from the course\u2019s tokenizer. Each turn has the customer\u2019s message, an order-tool result (about 223 tokens), the reply, and two retrieved help pages (246 to 362 tokens each). The window is 8,192 tokens with 1,024 reserved, an illustrative size like a small self-hosted model. The customer gave three facts early: their order number (turn 1), that a \u20b92,499 charger refund was approved (turn 4), and that deliveries should go to Nashik (turn 7).' },
    ],
    whyNeeded: [
      { type: 'list', items: [
        '**Too long is an error, not a slowdown.** The provider rejects a request that does not fit, at the worst moment: deep in a long conversation.',
        '**What you drop changes the answer.** Lose the system prompt and the rules are gone; lose the early facts and the customer repeats themselves.',
        '**Input tokens are the bill.** Every token in the window is paid on every turn ([Token Budgets](#/lesson/token-budgets)).',
        '**Estimates mislead.** The count you plan with must be the count the provider uses.',
      ] },
    ],
    predict: [
      { type: 'predict', question: 'The app sends the whole history every turn. In a 30-turn chat with tool results and two pages per turn, when does the request first stop fitting in 7,168 tokens?', checkId: 'everything', options: [
        { text: 'Turn 23, and every turn after it', correct: true, explain: 'History grows by about 300 tokens a turn until it passes the budget; at turn 30 it was 9,432.' },
        { text: 'Never: 8,192 tokens is plenty for a chat', explain: 'Tool results and pages fill it faster than the messages do.' },
        { text: 'Turn 2', explain: 'Turn 1 was only 610 tokens.' },
      ] },
    ],
    underTheHood: [
      { type: 'table', caption: 'Four packing strategies over the same 30 turns (input budget 7,168 tokens).', head: ['Strategy', 'Turns over the window', 'Turns without system prompt', 'Early facts present', 'Mean tokens'], rows: [
        ['Send everything', '8 (from turn 23)', '0', '100%', '4,952'],
        ['Trim from the front until it fits', '0', '8', '93.6%', '4,609'],
        ['System + pages + last 6 messages', '0', '0', '11.5%', '1,219'],
        ['Budgeted (below)', '0', '0', '100%', '4,651'],
      ] },
      { type: 'p', text: '**Trim from the front** is the easy fix and the dangerous one: the oldest item in the request is the system prompt, so it goes first. From turn 23 the assistant answered without its rules (including "never promise refunds over \u20b95,000 without a human").' },
      { type: 'p', text: '**Last N messages** is cheap and never overflows, but the order number survived in only 5 of 29 turns, because it was said once at the start.' },
      { type: 'worked', title: 'The budgeted packing order, turn 30', checkId: 'budgeted-turn', steps: [
        { text: 'Input budget: 8,192 window \u2212 1,024 reserve', value: '7,168' },
        { text: '1. System prompt (42 tokens), the new message and the [[pinned facts]] line', value: 'always' },
        { text: '2. Retrieved pages, best first, up to 40% of what is left', value: '2 pages' },
        { text: '3. History, newest first, while it fits', value: '63 messages' },
        { text: 'Total', value: '7,164 tokens: fits' },
      ], result: 'Nothing important depends on being recent: the rules and facts are always in, and old chatter is what gets dropped.' },
      { type: 'p', text: '**Pinned facts** are written once, when the fact appears (by the app, or by a summarizing call as in [Context Compaction](#/lesson/context-compaction)), and sent every turn: "Known facts: order AC-20417 (City 300 Plus); \u20b92,499 refund already approved for the charger; moving to Nashik; deliver there." A few dozen tokens keep the facts that a thousand tokens of history would otherwise carry.' },
      { type: 'p', text: '**Count with the real tokenizer.** The packing decision is only as good as the count. "Characters \u00f7 4" is a common [[token estimate]], and on the course\u2019s tokenizer it was:' },
      { type: 'table', head: ['Text', 'Real tokens', 'Characters \u00f7 4', 'Real \u00f7 estimate'], rows: [
        ['An English reply sentence', '27', '35', '0.77'],
        ['Order code, amount, reference, timestamp', '34', '17', '2.00'],
        ['A Hindi sentence', '18', '13', '1.38'],
        ['A small JSON tool result', '34', '24', '1.42'],
      ] },
      { type: 'p', text: 'Codes, numbers, JSON and non-English text use more tokens per character, and those are exactly what tool results contain. Each model family has its own tokenizer, so count with the one you will call. The Claude API has a free token-counting endpoint for this, with its own rate limit.' },
      { type: 'p', text: '**Where you put it matters.** *Lost in the Middle* (2023) found models often use information at the start or end of a long input better than in the middle. A common response is to put the best pages at the edges: ranked pages 1, 2, 3, 4, 5 are sent in the order 1, 3, 5, 4, 2, so the two best are first and last.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Windows are much larger on many hosted models, and the same rules still apply, because cost and latency grow with every token and long-context quality is uneven. Measure your own long-conversation tail: the few chats that run far longer than usual are where the window and the bill break. When packing must drop something important, summarize it rather than cut it, and log what was dropped so you can see it in traces.' },
    ],
    visual: [
      { type: 'p', text: 'The 30 turns, one strategy at a time: tokens against the budget, the system prompt, and which early facts are still in the request.' },
      { type: 'viz', id: 'context-window-management' },
    ],
    code: [
      { type: 'p', text: '`ai.buildSupportChat()` builds the chat with real token counts; `ai.packContext(chat, turn, { strategy })` packs one turn, `ai.simulateContext(chat, { strategy })` runs all 30, `ai.estimateTokenErrors()` compares the estimate, and `ai.edgeOrder(list)` reorders pages.' },
      { type: 'playground', examples: [
        { id: 'cw-compare', title: 'Four strategies', description: 'Overflows, lost system prompt, facts kept.', code: `const chat = ai.buildSupportChat();
for (const s of ['everything', 'trim-front', 'last-n', 'budgeted']) {
  const r = ai.simulateContext(chat, { strategy: s });
  console.log(s.padEnd(11), 'over:', r.overflows, '| no system:', r.missingSystem, '| facts:', (r.factsKept * 100).toFixed(1) + '%', '| mean', Math.round(r.meanTokens));
}
` },
        { id: 'cw-turn', title: 'One turn, packed', description: 'What the budgeted strategy put in at turn 30.', code: `const chat = ai.buildSupportChat();
const p = ai.packContext(chat, 30, { strategy: 'budgeted' });
console.log(p.tokens, 'tokens, fits:', p.fits, '| pages', p.pages, '| messages', p.messages);
for (const x of p.items.slice(0, 5)) console.log(x.kind, x.id, x.tokens);
` },
        { id: 'cw-estimate', title: 'Characters ÷ 4', description: 'The estimate against the real count.', code: `for (const e of ai.estimateTokenErrors()) console.log(e.real, 'real vs', e.estimate, 'estimated |', e.text.slice(0, 50));
console.log(ai.edgeOrder(['p1', 'p2', 'p3', 'p4', 'p5']));
` },
      ] },
      { type: 'code', lang: 'js', readOnly: 'A budgeted packer (illustrative)', code: `function pack({ system, pinned, newest, pages, history }, { window, reserve, count, pageShare = 0.4 }) {
  const parts = [system, pinned, newest];
  let left = window - reserve - parts.reduce((s, p) => s + count(p), 0);
  if (left < 0) throw new Error('rules + new message do not fit');
  let pageBudget = Math.floor(left * pageShare);
  for (const p of pages) if (count(p) <= pageBudget) { parts.push(p); pageBudget -= count(p); left -= count(p); }
  const kept = [];
  for (const m of [...history].reverse()) { if (count(m) > left) break; kept.unshift(m); left -= count(m); }
  return [system, pinned, ...parts.slice(3), ...kept, newest];
}`, notes: [{ line: 2, text: 'What must always go in.' }, { line: 3, text: 'The answer\u2019s room is taken off first.' }, { line: 6, text: 'Pages have their own share, so history cannot crowd them out (or the reverse).' }, { line: 8, text: 'Newest first, then put back in time order.' }] },
    ],
    tradeoffs: [
      { type: 'table', head: ['Approach', 'Gain', 'Cost'], rows: [
        ['Send everything', 'Nothing lost while it fits', 'Fails on long chats; most expensive'],
        ['Trim from the front', 'Always fits', 'Loses the system prompt and early facts'],
        ['Last N messages', 'Cheap, predictable', 'Forgets anything said early'],
        ['Budget + pinned facts', 'Fits and keeps what matters', 'Must decide and maintain the facts'],
        ['Summarize old history', 'Keeps gist of everything', 'An extra call; summaries can drop details'],
        ['Larger-window model', 'Fewer decisions', 'Higher cost per turn; middle still under-used'],
      ] },
    ],
    mistakes: [
      { type: 'list', items: [
        '**Forgetting the answer\u2019s room.** A request that fits exactly leaves no space to reply.',
        '**Trimming from the front.** The first thing in the request is usually the most important.',
        '**Estimating tokens from characters** for tool results, codes or other languages.',
        '**Letting tool results grow unchecked.** One verbose lookup per turn filled more of this window than the conversation did.',
        '**Putting the key page in the middle** of a long list of pages.',
      ] },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      { type: 'list', items: [
        'Input budget = window \u2212 answer reserve: 8,192 \u2212 1,024 = 7,168 tokens here.',
        'Sending everything overflowed from turn 23; trimming from the front lost the rules for 8 turns.',
        'Last 6 messages kept only 11.5% of early facts; pinned facts plus a budget kept all of them.',
        'Count with the real tokenizer: characters \u00f7 4 was off by up to 2\u00d7 on codes and numbers.',
        'Put the most important context at the start or end, not the middle.',
      ] },
    ],
  },

  exercises: [
    {
      id: 'cw-easy-budget',
      type: 'calculate',
      difficulty: 'easy',
      title: 'The input budget',
      task: 'The window is 8,192 tokens and the answer may be up to 1,024 tokens. How many tokens may the request use?',
      expected: 'Tokens.',
      answer: 7168,
      tolerance: 1e-9,
      verify: () => WINDOW - RESERVE_OUTPUT,
      hints: ['Window minus reserve.'],
      solution: { explanation: '**7,168.** The answer\u2019s room is taken off before anything is packed.' },
    },
    {
      id: 'cw-easy-front',
      type: 'predict',
      difficulty: 'easy',
      title: 'What goes first?',
      task: 'The request is [system prompt, page, page, message 1, message 2, …] and the app removes items from the front until it fits. What is removed first?',
      expected: 'One option.',
      options: [
        { text: 'The system prompt', correct: true, why: 'It is the first item, so trimming from the front drops the rules before anything else.' },
        { text: 'The oldest message', why: 'Only if the system prompt is kept aside.' },
        { text: 'The longest page', why: 'Front trimming does not look at size.' },
      ],
      hints: ['Read the list from the left.'],
      solution: { explanation: '**The system prompt**: in the simulation it was missing for 8 turns.' },
    },
    {
      id: 'cw-medium-estimate',
      type: 'calculate',
      difficulty: 'medium',
      title: 'How wrong is the estimate?',
      task: 'The text "Order AC-20417: ₹2,499 refund, ref RF-88213-B, 2026-12-21T10:15:00Z." is 34 real tokens and 17 by characters ÷ 4. Real ÷ estimate?',
      expected: 'A ratio, two decimals.',
      answer: 2,
      tolerance: 0.005,
      verify: async () => { const { count } = await setup(); return r2(estimateErrors(count, [ESTIMATE_SAMPLES[1]])[0].ratio); },
      hints: ['34 ÷ 17.'],
      solution: { explanation: '**2.00.** Planning a tool result like this with the estimate would undercount it by half.' },
    },
    {
      id: 'cw-medium-design',
      type: 'design',
      difficulty: 'medium',
      title: 'Choose a strategy',
      task: 'Rules: never exceed the window, always keep the system prompt, and keep the three early facts in every turn. Which strategy meets all three?',
      expected: 'One option.',
      options: [
        { text: 'Budgeted, with pinned facts', correct: true, why: '0 overflows, system always in, 100% of facts.' },
        { text: 'Trim from the front', why: 'Fits, but loses the system prompt.' },
        { text: 'Last 6 messages', why: 'Fits and keeps the system prompt, but forgets early facts.' },
      ],
      verify: async () => { const r = await runs(); const ok = Object.values(r).filter((x) => x.overflows === 0 && x.missingSystem === 0 && x.factsKept === 1); return ok.length === 1 && ok[0].strategy === 'budgeted' ? 'Budgeted, with pinned facts' : 'none'; },
      hints: ['Check each rule in the table.'],
      solution: { explanation: '**Budgeted.** It is the only one that passes all three.' },
    },
    {
      id: 'cw-medium-edge',
      type: 'predict',
      difficulty: 'medium',
      title: 'Edges first',
      task: 'Five pages ranked best to worst: A, B, C, D, E. In what order does edge ordering send them?',
      expected: 'One option.',
      options: [
        { text: 'A, C, E, D, B', correct: true, why: 'Alternate front and back, so the two best are first and last and the weakest is in the middle.' },
        { text: 'E, D, C, B, A', why: 'That puts the best page last only.' },
        { text: 'A, B, C, D, E', why: 'That is the ranked order, unchanged.' },
      ],
      verify: () => edgeOrder(['A', 'B', 'C', 'D', 'E']).join(', '),
      hints: ['1st goes to the front, 2nd to the back, 3rd to the front …'],
      solution: { explanation: '**A, C, E, D, B.** It is cheap to do; measure whether it helps on your own model.' },
    },
    {
      id: 'cw-build-history',
      type: 'build',
      difficulty: 'hard',
      title: 'Newest first, oldest first out',
      task: 'Write `fitHistory(messages, budget)`: messages are `{ id, tokens }` in time order. Keep the newest messages whose tokens add up to at most budget, stopping at the first one that does not fit, and return them in time order.',
      expected: 'Messages a (40), b (30), c (20) with budget 55: c fits (20), b fits (50 in total), a does not, so [b, c].',
      starter: `function fitHistory(messages, budget) {
  const kept = [];
  let left = budget;
  for (const m of messages) {
    if (m.tokens > left) break;
    kept.push(m);
    left -= m.tokens;
  }
  return kept;
}
`,
      checkCode: `const ms = [{ id: 'a', tokens: 40 }, { id: 'b', tokens: 30 }, { id: 'c', tokens: 20 }];
ai.checkEqual('newest kept', fitHistory(ms, 55).map((m) => m.id), ['b', 'c']);
ai.checkEqual('all fit', fitHistory(ms, 90).map((m) => m.id), ['a', 'b', 'c']);
ai.checkEqual('stop at first misfit', fitHistory([{ id: 'x', tokens: 5 }, { id: 'y', tokens: 50 }, { id: 'z', tokens: 10 }], 30).map((m) => m.id), ['z']);
ai.checkEqual('none', fitHistory(ms, 10), []);`,
      hints: ['Walk the list from the end.', 'Use unshift to keep time order.'],
      solution: {
        code: `function fitHistory(messages, budget) {
  const kept = [];
  let left = budget;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.tokens > left) break;
    kept.unshift(m);
    left -= m.tokens;
  }
  return kept;
}
`,
        explanation: 'Stopping at the first misfit (instead of skipping it) keeps the history continuous, so the model never sees a reply without the question before it.',
      },
    },
    {
      id: 'cw-fix-trim',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Keep the rules',
      task: '`trimToFit(items, limit)` removes items from the front until the total tokens fit, so it removes the system prompt first. Fix it so items with `keep: true` are never removed: drop the oldest removable item each time instead.',
      expected: 'A kept system prompt survives; the oldest messages go.',
      starter: `function trimToFit(items, limit) {
  const out = [...items];
  const total = () => out.reduce((s, x) => s + x.tokens, 0);
  while (total() > limit && out.length > 0) out.shift();
  return out;
}
`,
      checkCode: `const items = [{ id: 'system', tokens: 40, keep: true }, { id: 'm1', tokens: 50 }, { id: 'm2', tokens: 50 }, { id: 'new', tokens: 20, keep: true }];
ai.checkEqual('drops oldest message', trimToFit(items, 120).map((x) => x.id), ['system', 'm2', 'new']);
ai.checkEqual('drops both', trimToFit(items, 60).map((x) => x.id), ['system', 'new']);
ai.checkEqual('already fits', trimToFit(items, 500).length, 4);
ai.checkEqual('keeps even when over', trimToFit(items, 10).map((x) => x.id), ['system', 'new']);`,
      hints: ['Find the index of the first item without keep.', 'Stop when there is none.'],
      solution: {
        code: `function trimToFit(items, limit) {
  const out = [...items];
  const total = () => out.reduce((s, x) => s + x.tokens, 0);
  while (total() > limit) {
    const i = out.findIndex((x) => !x.keep);
    if (i === -1) break;
    out.splice(i, 1);
  }
  return out;
}
`,
        explanation: 'When even the kept items do not fit, the function returns them anyway; the caller should treat that as an error (as the budgeted packer above does) rather than send an oversized request.',
      },
    },
  ],

  quiz: [
    {
      question: 'Why reserve tokens for the output before packing?',
      options: [
        { text: 'The answer\u2019s length counts against the same window', correct: true, explain: 'A request that fills the window leaves no room to reply.' },
        { text: 'Output tokens are cheaper', explain: 'They are usually more expensive; the reason is space.' },
        { text: 'Providers reject requests over 50% full', explain: 'No such rule.' },
      ],
    },
    {
      question: 'What went wrong with trimming from the front?',
      options: [
        { text: 'The system prompt was the oldest item, so it was removed first', correct: true, explain: 'The last 8 turns had no rules.' },
        { text: 'It still overflowed', explain: 'It always fitted.' },
        { text: 'It was far more expensive', explain: 'It used about as many tokens as the budgeted strategy.' },
      ],
    },
    {
      question: 'How did the budgeted strategy keep the order number from turn 1 in turn 30?',
      options: [
        { text: 'A short pinned-facts line is sent on every turn', correct: true, explain: 'Facts do not depend on old messages surviving.' },
        { text: 'It kept the whole history', explain: 'That would not fit.' },
        { text: 'The model remembered it', explain: 'Models remember nothing between requests.' },
      ],
    },
    {
      question: 'Why count tokens with the real tokenizer?',
      options: [
        { text: 'Estimates like characters \u00f7 4 can be off by 2\u00d7 on codes, numbers, JSON and other languages', correct: true, explain: 'And tool results are full of those.' },
        { text: 'It is required by the API', explain: 'It is required for packing decisions you can rely on.' },
        { text: 'The estimate always overcounts, wasting space', explain: 'It undercounted three of the four samples.' },
      ],
    },
  ],

  checks: [
    { id: 'everything', compute: async () => { const r = (await runs()).everything; return [r.overflows, r.firstOverflow, r.maxTokens]; }, expected: [8, 23, 9432] },
    { id: 'table', compute: async () => { const r = await runs(); return ['everything', 'trim-front', 'last-n', 'budgeted'].map((s) => [r[s].overflows, r[s].missingSystem, pct(r[s].factsKept), Math.round(r[s].meanTokens)]); }, expected: [[8, 0, 100, 4952], [0, 8, 93.6, 4609], [0, 0, 11.5, 1219], [0, 0, 100, 4651]] },
    { id: 'trim-lost', compute: async () => (await runs())['trim-front'].rows.find((r) => !r.hasSystem).turn, expected: 23 },
    { id: 'last-n-order', compute: async () => factShare((await runs())['last-n'], 'order'), expected: [5, 29] },
    { id: 'budgeted-turn', compute: async () => { const { count, chat } = await setup(); const p = packContext(chat, 30, { strategy: 'budgeted', count }); return [WINDOW - RESERVE_OUTPUT, chat.system.tokens, p.pages, p.messages, p.tokens, p.fits]; }, expected: [7168, 42, 2, 63, 7164, true] },
    { id: 'chat-sizes', compute: async () => { const { chat } = await setup(); const d = Object.values(chat.docs).map((x) => x.tokens); return [chat.messages[1].tokens, Math.min(...d), Math.max(...d), chat.turns, (await runs()).everything.rows[0].tokens]; }, expected: [223, 246, 362, 30, 610] },
    { id: 'estimates', compute: async () => { const { count } = await setup(); return estimateErrors(count, ESTIMATE_SAMPLES).map((e) => [e.real, e.estimate, r2(e.ratio)]); }, expected: [[27, 35, 0.77], [34, 17, 2], [18, 13, 1.38], [34, 24, 1.42]] },
    { id: 'facts', compute: () => FACTS.map((f) => f.turn), expected: [1, 4, 7] },
    { id: 'edge', compute: () => edgeOrder([1, 2, 3, 4, 5]), expected: [1, 3, 5, 4, 2] },
    { id: 'growth', compute: async () => { const r = (await runs()).everything.rows; return Math.round((r[21].tokens - r[0].tokens) / 21); }, expected: 300, tolerance: 15 },
  ],
};
